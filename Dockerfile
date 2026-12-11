# Stage 1: Build React + TypeScript + Tailwind frontend
FROM node:22-slim AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Python FastAPI backend serving both /api/* and built SPA on port 7860 (HF Spaces)
FROM python:3.13-slim
WORKDIR /app

# Create non-root user (required by Hugging Face Spaces)
RUN useradd -m -u 1000 user

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY data/sindh_rules/ ./data/sindh_rules/
COPY data/jurisdictions/ ./data/jurisdictions/
COPY backend/ ./backend/
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

# Ensure rules directory is writable by non-root user for Notification Update Center
RUN chown -R user:user /app

USER user
ENV PYTHONPATH=/app/backend
ENV PORT=7860

EXPOSE 7860

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
