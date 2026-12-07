FROM mcr.microsoft.com/playwright:v1.55.0-noble
WORKDIR /qa
RUN npm install --no-audit --no-fund --ignore-scripts playwright@1.55.0
COPY browser.mjs checkout.mjs ./
CMD ["node","browser.mjs"]
