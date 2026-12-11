FROM node:22-alpine

WORKDIR /app

COPY package.json server.json SKILL.md README.md ./
COPY bin ./bin
COPY src ./src
COPY skills ./skills

RUN chown -R node:node /app
USER node

ENTRYPOINT ["node", "bin/subrail-mcp.mjs"]
