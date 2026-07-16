import os
import re
import base64
import requests
from typing import Dict, Any, Tuple

def get_onedrive_direct_url(shared_url: str) -> str:
    """
    Transforms OneDrive sharing links to direct download links.
    """
    try:
        encoded_url = base64.b64encode(shared_url.encode("utf-8")).decode("utf-8")
        encoded_url = encoded_url.replace("/", "_").replace("+", "-").rstrip("=")
        return f"https://api.onedrive.com/v1.0/shares/u!{encoded_url}/root/content"
    except Exception:
        return shared_url

def get_dropbox_direct_url(url: str) -> str:
    """
    Transforms Dropbox links to direct download links.
    """
    if "dropbox.com" in url:
        if "dl=0" in url:
            return url.replace("dl=0", "dl=1")
        elif "dl=1" not in url:
            connector = "&" if "?" in url else "?"
            return f"{url}{connector}dl=1"
    return url

def get_google_drive_file_id(url: str) -> str:
    """
    Extracts Google Drive file ID from standard links.
    """
    if "/file/d/" in url:
        return url.split("/file/d/")[1].split("/")[0]
    elif "id=" in url:
        match = re.search(r"id=([a-zA-Z0-9_-]+)", url)
        if match:
            return match.group(1)
    return ""

def download_file(url: str, destination: str, progress_callback=None) -> int:
    """
    Downloads file from URL supporting Google Drive, Dropbox, OneDrive, and Direct Links.
    """
    session = requests.Session()
    
    # Pre-process URLs
    gdrive_id = get_google_drive_file_id(url)
    if gdrive_id:
        # Handle Google Drive
        download_url = "https://docs.google.com/uc?export=download"
        params = {'id': gdrive_id}
        response = session.get(download_url, params=params, stream=True)
        
        # Check for virus warning confirmation
        token = None
        for key, value in response.cookies.items():
            if key.startswith('download_warning'):
                token = value
                break
        if token:
            params = {'id': gdrive_id, 'confirm': token}
            response = session.get(download_url, params=params, stream=True)
    else:
        # Handle OneDrive or Dropbox or Direct
        if "1drv.ms" in url or "onedrive.live.com" in url:
            download_url = get_onedrive_direct_url(url)
        elif "dropbox.com" in url:
            download_url = get_dropbox_direct_url(url)
        else:
            download_url = url
            
        response = session.get(download_url, stream=True, timeout=30)
    
    if response.status_code != 200:
        raise Exception(f"Failed to download file from URL (HTTP {response.status_code})")
        
    total_length = response.headers.get('content-length')
    total_bytes = int(total_length) if total_length else 0
    downloaded_bytes = 0
    
    # Ensure folder directory exists
    os.makedirs(os.path.dirname(destination), exist_ok=True)
    
    with open(destination, 'wb') as f:
        for chunk in response.iter_content(chunk_size=65536):
            if chunk:
                f.write(chunk)
                downloaded_bytes += len(chunk)
                if progress_callback and total_bytes > 0:
                    progress_callback(downloaded_bytes, total_bytes)
                    
    return downloaded_bytes

def parse_play_store_metadata(url: str) -> Dict[str, Any]:
    """
    Parses package_name and app name from Google Play Store.
    """
    package_name = ""
    match = re.search(r"[?&]id=([a-zA-Z0-9._]+)", url)
    if match:
        package_name = match.group(1)
    
    if not package_name:
        # Try finding in path segments
        segments = url.rstrip("/").split("/")
        if segments:
            last = segments[-1]
            if "." in last:
                package_name = last
                
    title = package_name or "Play Store App"
    try:
        r = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=5)
        if r.status_code == 200:
            title_match = re.search(r"<title[^>]*>(.*?)</title>", r.text, re.IGNORECASE)
            if title_match:
                full_title = title_match.group(1)
                if " - Apps on Google Play" in full_title:
                    title = full_title.replace(" - Apps on Google Play", "").strip()
                else:
                    title = full_title.strip()
    except Exception:
        pass
        
    return {
        "title": title,
        "package_name": package_name,
        "version": "Varies with device",
        "metadata_json": {"scraped_url": url}
    }
