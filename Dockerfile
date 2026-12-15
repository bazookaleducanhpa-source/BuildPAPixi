FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY pixi-scene/package*.json ./pixi-scene/
RUN npm ci --prefix pixi-scene --include=dev
COPY Assets/PlayableStubs/Levels/PlaygroundLevels.txt ./Assets/PlayableStubs/Levels/PlaygroundLevels.txt
COPY playable-studio/ ./playable-studio/
COPY pixi-scene/ ./pixi-scene/
RUN mkdir -p /data && chown -R node:node /data /app/pixi-scene
USER node
ENV STUDIO_DATA_DIR=/data STUDIO_BIND=0.0.0.0 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN npm run build --prefix pixi-scene
EXPOSE 8011
CMD ["python3","playable-studio/server.py"]
