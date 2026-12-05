FROM node:24-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends procps stress-ng python3 && rm -rf /var/lib/apt/lists/*
RUN useradd -m tester
USER tester
WORKDIR /home/tester
