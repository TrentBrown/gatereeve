#!/bin/bash
# Copy the read-only source mount onto the container's overlay filesystem.
set -e
mkdir -p ~/repo && cd /src && tar --exclude=./cli/node_modules --exclude=./.git --exclude=./apps/desktop/node_modules --exclude=./dist -cf - . | (cd ~/repo && tar xf -)
cd ~/repo && git init -q && git -c user.name=t -c user.email=t@example.invalid add -A >/dev/null && git -c user.name=t -c user.email=t@example.invalid commit -qm src
npm ci --prefix cli >/dev/null 2>&1
git config --global user.name "Lab"; git config --global user.email lab@example.invalid
