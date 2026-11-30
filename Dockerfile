# Image de production ENSA EnergyOS : le site React compilé + l'API FastAPI dans un seul service.
#   docker build -t energyos .
#   docker run -p 8000:8000 --env-file backend/.env -e ENSA_ALLOWED_HOSTS=localhost -v energyos-data:/data energyos

# --- 1. Compilation du site --------------------------------------------------
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Adresse e-mail / téléphone affichés sur le site et le devis (facultatif)
ARG VITE_CONTACT_EMAIL=""
ARG VITE_CONTACT_PHONE=""
RUN npm run build

# --- 2. Serveur Python -------------------------------------------------------
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENSA_DB_PATH=/data/app.db \
    ENSA_FRONTEND_DIST=/app/frontend/dist
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ backend/
COPY --from=web /web/dist frontend/dist
# Utilisateur sans privilèges ; /data contient la base des comptes (à monter sur un disque persistant).
RUN useradd --create-home --uid 10001 energyos && mkdir -p /data && chown -R energyos /data backend/data
USER energyos
EXPOSE 8000
# --proxy-headers : derrière l'hébergeur (HTTPS), l'adresse IP réelle du visiteur sert à la limite de débit.
CMD ["sh", "-c", "uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
