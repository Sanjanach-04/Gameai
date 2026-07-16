import os
import uuid
import logging
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Depends, BackgroundTasks, Query
from sqlalchemy.orm import Session
from typing import List, Optional, Dict, Any
from datetime import datetime

from app.database.session import get_db
from app.models.game import Game
from app.schemas.game import GameResponse
from app.services.apk_service import APKService
from app.services.apk_installer import APKInstallerService
from app.services.apk_launcher import APKLauncherService
from app.utils.downloader import download_file, parse_play_store_metadata

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/games", tags=["games"])
apk_service = APKService()
apk_installer = APKInstallerService()
apk_launcher = APKLauncherService()

# Helper background task to handle downloading and parsing of URL imports
def download_and_process_game_task(game_id: int, url: str, db_session_creator):
    db: Session = db_session_creator()
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        db.close()
        return

    try:
        # Create temp filename
        ext = ".apk"
        if ".xapk" in url.lower():
            ext = ".xapk"
            
        filename = f"{uuid.uuid4()}{ext}"
        destination = os.path.join(apk_service.upload_dir, filename)
        
        # Update state to processing
        game.status = "processing"
        db.commit()
        
        # Start download
        download_file(url, destination)
        
        # Process package metadata
        parsed_data = apk_service.parse_apk(destination)
        
        # Save results to database
        game.title = parsed_data["title"]
        game.package_name = parsed_data["package_name"]
        game.version = parsed_data["version"]
        game.size_bytes = parsed_data["size_bytes"]
        game.file_path = destination
        game.metadata_json = parsed_data["metadata_json"]
        game.status = "completed"
        db.commit()
        logger.info(f"Background download and parse completed for game ID {game_id}")
    except Exception as e:
        logger.error(f"Failed to download and process game ID {game_id}: {str(e)}")
        game.status = "failed"
        game.error_message = str(e)
        db.commit()
    finally:
        db.close()

@router.get("/", response_model=List[GameResponse])
def get_games(db: Session = Depends(get_db)):
    return db.query(Game).order_by(Game.created_at.desc()).all()

@router.get("/{game_id}", response_model=GameResponse)
def get_game(game_id: int, db: Session = Depends(get_db)):
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
    return game

@router.post("/upload", response_model=GameResponse)
async def upload_game(
    file: UploadFile = File(...),
    db: Session = Depends(get_db)
):
    filename = file.filename
    # Validate extension
    if not (filename.lower().endswith(".apk") or filename.lower().endswith(".xapk")):
        raise HTTPException(status_code=400, detail="Only APK or XAPK files are supported.")
        
    try:
        # Save uploaded file
        unique_name = f"{uuid.uuid4()}_{filename}"
        destination = os.path.join(apk_service.upload_dir, unique_name)
        
        # Make sure upload dir exists
        os.makedirs(os.path.dirname(destination), exist_ok=True)
        
        with open(destination, "wb") as buffer:
            contents = await file.read()
            buffer.write(contents)
            
        # Parse APK/XAPK metadata
        parsed_data = apk_service.parse_apk(destination)
        
        # Create database record
        db_game = Game(
            title=parsed_data["title"],
            package_name=parsed_data["package_name"],
            game_type="apk",
            file_path=destination,
            version=parsed_data["version"],
            size_bytes=parsed_data["size_bytes"],
            status="completed",
            metadata_json=parsed_data["metadata_json"]
        )
        db.add(db_game)
        db.commit()
        db.refresh(db_game)
        return db_game
    except Exception as e:
        logger.error(f"Failed uploading/parsing game: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to process game package: {str(e)}")

@router.post("/import-url", response_model=GameResponse)
async def import_game_url(
    background_tasks: BackgroundTasks,
    url: str = Form(...),
    game_type: str = Form(...), # "apk", "play_store", "web"
    title: Optional[str] = Form(None),
    db: Session = Depends(get_db)
):
    if game_type == "play_store":
        # Scrape Play Store details synchronously
        try:
            metadata = parse_play_store_metadata(url)
            db_game = Game(
                title=title or metadata["title"],
                package_name=metadata["package_name"],
                game_type="play_store",
                play_store_url=url,
                version=metadata["version"],
                status="completed",
                metadata_json=metadata["metadata_json"]
            )
            db.add(db_game)
            db.commit()
            db.refresh(db_game)
            return db_game
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to fetch Play Store metadata: {str(e)}")
            
    elif game_type == "web":
        # Store Web URL details synchronously
        db_game = Game(
            title=title or "Web HTML5 Game",
            game_type="web",
            web_url=url,
            status="completed"
        )
        db.add(db_game)
        db.commit()
        db.refresh(db_game)
        return db_game
        
    elif game_type == "apk":
        # Create a pending Game record for background downloading
        db_game = Game(
            title=title or "Importing Game APK...",
            game_type="apk",
            status="downloading",
            metadata_json={"source_url": url}
        )
        db.add(db_game)
        db.commit()
        db.refresh(db_game)
        
        # Enqueue background download task
        # Pass session creator function to run safely in background thread
        from app.database.session import SessionLocal
        background_tasks.add_task(
            download_and_process_game_task,
            db_game.id,
            url,
            SessionLocal
        )
        return db_game
    else:
        raise HTTPException(status_code=400, detail="Invalid game_type specified.")

@router.delete("/{game_id}")
def delete_game(game_id: int, db: Session = Depends(get_db)):
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
        
    # Delete associated file if it exists
    if game.file_path and os.path.exists(game.file_path):
        try:
            os.remove(game.file_path)
        except Exception as e:
            logger.error(f"Failed to delete file {game.file_path}: {str(e)}")
            
    db.delete(game)
    db.commit()
    return {"status": "success", "message": "Game deleted successfully"}

# --- APK INSTALLATION ROUTERS ---

@router.post("/{game_id}/install")
def install_game_package(
    game_id: int,
    payload: Dict[str, Any],
    db: Session = Depends(get_db)
):
    """
    Triggers ADB installation of the game's APK package onto an active device.
    """
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    if game.game_type != "apk":
        raise HTTPException(
            status_code=400,
            detail="Cannot deploy link references. Only binary APK/XAPK games support direct sandbox installation."
        )

    if not game.file_path:
        raise HTTPException(
            status_code=400,
            detail="The game package binary is not uploaded or available."
        )

    device_id = payload.get("device_id")
    is_mock = payload.get("is_mock", False)

    if not device_id:
        raise HTTPException(status_code=400, detail="device_id is required for deployment")

    result = apk_installer.install_game(
        game_id=game.id,
        file_path=game.file_path,
        package_name=game.package_name,
        device_id=device_id,
        is_mock=is_mock
    )
    
    if result["status"] == "failed":
        raise HTTPException(status_code=500, detail=result["error"])
        
    return result

@router.get("/{game_id}/install-status")
def check_game_install_status(
    game_id: int,
    device_id: str = Query(...),
    is_mock: bool = Query(False),
    db: Session = Depends(get_db)
):
    """
    Checks if the game package is installed on the target device.
    """
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    if game.game_type != "apk" or not game.package_name:
        return {"installed": False, "status": "not_supported"}

    installed = apk_installer.check_is_installed(
        package_name=game.package_name,
        device_id=device_id,
        is_mock=is_mock,
        game_id=game.id
    )

    return {
        "installed": installed,
        "status": "installed" if installed else "not_installed"
    }

# --- APK LAUNCH & CONTROL ROUTERS ---

@router.post("/{game_id}/launch")
def launch_game_package(
    game_id: int,
    payload: Dict[str, Any],
    db: Session = Depends(get_db)
):
    """
    Launches the installed APK onto the emulator device.
    """
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    if game.game_type != "apk" or not game.package_name:
        raise HTTPException(status_code=400, detail="Only APK files can be launched directly.")

    device_id = payload.get("device_id")
    is_mock = payload.get("is_mock", False)

    if not device_id:
        raise HTTPException(status_code=400, detail="device_id is required")

    main_activity = None
    if game.metadata_json:
        main_activity = game.metadata_json.get("main_activity")

    res = apk_launcher.launch_game(
        game_id=game.id,
        package_name=game.package_name,
        device_id=device_id,
        is_mock=is_mock,
        main_activity=main_activity
    )

    if res["status"] == "failed":
        raise HTTPException(status_code=500, detail=res["error"])

    return res

@router.post("/{game_id}/close")
def close_game_package(
    game_id: int,
    payload: Dict[str, Any],
    db: Session = Depends(get_db)
):
    """
    Forces the game app to close.
    """
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    if game.game_type != "apk" or not game.package_name:
        raise HTTPException(status_code=400, detail="Only APK packages support force stop controls.")

    device_id = payload.get("device_id")
    is_mock = payload.get("is_mock", False)

    if not device_id:
        raise HTTPException(status_code=400, detail="device_id is required")

    res = apk_launcher.close_game(
        game_id=game.id,
        package_name=game.package_name,
        device_id=device_id,
        is_mock=is_mock
    )
    return res

@router.post("/{game_id}/restart")
def restart_game_package(
    game_id: int,
    payload: Dict[str, Any],
    db: Session = Depends(get_db)
):
    """
    Restarts the game application.
    """
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    device_id = payload.get("device_id")
    is_mock = payload.get("is_mock", False)

    if not device_id:
        raise HTTPException(status_code=400, detail="device_id is required")

    # Stop then launch
    apk_launcher.close_game(game_id=game.id, package_name=game.package_name, device_id=device_id, is_mock=is_mock)
    
    main_activity = None
    if game.metadata_json:
        main_activity = game.metadata_json.get("main_activity")

    res = apk_launcher.launch_game(
        game_id=game.id,
        package_name=game.package_name,
        device_id=device_id,
        is_mock=is_mock,
        main_activity=main_activity
    )
    return res

@router.get("/{game_id}/run-status")
def get_game_run_status(
    game_id: int,
    device_id: str = Query(...),
    is_mock: bool = Query(False),
    db: Session = Depends(get_db)
):
    """
    Queries if the application package is running in the foreground.
    """
    game = db.query(Game).filter(Game.id == game_id).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")

    if game.game_type != "apk" or not game.package_name:
        return {"running": False, "package_name": None}

    running = apk_launcher.check_is_running(
        package_name=game.package_name,
        device_id=device_id,
        is_mock=is_mock,
        game_id=game.id
    )

    return {
        "running": running,
        "package_name": game.package_name
    }
