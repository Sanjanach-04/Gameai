# GameQA AI - AI-Powered Android Game Testing Platform

GameQA AI is a production-ready web platform built to automate testing for Android games (APKs/XAPKs), Play Store games, and browser-based games using AI agents.

## Project Architecture

The codebase is organized as a monorepo consisting of a FastAPI backend and a Next.js (App Router) frontend.

```
gameai/
├── backend/            # FastAPI Python Application
│   ├── app/
│   │   ├── api/        # REST Controllers / Routers
│   │   ├── database/   # Database connection & DB session lifecycle
│   │   ├── models/     # SQLAlchemy declarative models
│   │   ├── schemas/    # Pydantic validation schemas
│   │   ├── services/   # Core testing and AI agent logic
│   │   └── utils/      # Shared helpers (APK parsing, logger)
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/           # Next.js App Router Application
│   ├── src/
│   │   ├── app/        # Pages, routes, and layout templates
│   │   └── components/ # Reusable UI components
│   ├── Dockerfile
│   └── package.json
└── docker-compose.yml  # Docker multi-container setup
```

## Tech Stack

### Frontend
- **Framework**: Next.js 15+ (App Router)
- **Language**: TypeScript
- **Styling**: Tailwind CSS
- **Animations**: Framer Motion
- **Icons**: Lucide React

### Backend
- **Framework**: FastAPI
- **Language**: Python 3.10+
- **ORM**: SQLAlchemy
- **Database**: PostgreSQL (Docker-orchestrated)

## Getting Started

To spin up the entire stack (PostgreSQL database, FastAPI backend, and Next.js frontend), run:

```bash
docker-compose up --build
```

- **Frontend**: http://localhost:3000
- **Backend API Docs**: http://localhost:8000/docs
