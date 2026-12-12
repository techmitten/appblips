# The AppBlips Android builder image: JDK 21, Node 24, the Android SDK, and a
# Capacitor 8 template whose Gradle cache is already warm, so job builds run
# offline with no network. Every job stage runs in a fresh container from
# this image. Build it from build-server/: docker build -t appblips-android-builder image
FROM node:24-bookworm-slim AS node

FROM eclipse-temurin:21-jdk-noble

ARG BUILDER_VERSION=dev
ARG CMDLINE_TOOLS=17093898
ARG CMDLINE_TOOLS_SHA1=004febf4fc1c08a429c3a8bb9811ce5b48c69652
ARG CAPACITOR_VERSION=8.6.3
LABEL org.appblips.builder.version=$BUILDER_VERSION

ENV ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk \
    GRADLE_USER_HOME=/opt/gradle-home \
    PATH=/opt/android-sdk/cmdline-tools/latest/bin:$PATH \
    NPM_CONFIG_UPDATE_NOTIFIER=false

RUN apt-get update \
 && apt-get install -y --no-install-recommends unzip zip imagemagick ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && node --version && npm --version

# Ubuntu images ship a user "ubuntu" with uid 1000; jobs run as "builder" (1000).
RUN (userdel -r ubuntu 2>/dev/null || true) && useradd -m -u 1000 -s /bin/bash builder

COPY imagemagick-policy.xml /etc/ImageMagick-6/policy.xml

RUN mkdir -p $ANDROID_HOME/cmdline-tools $GRADLE_USER_HOME /opt/appblips/template \
 && curl -fsSL -o /tmp/ct.zip https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS}_latest.zip \
 && echo "${CMDLINE_TOOLS_SHA1}  /tmp/ct.zip" | sha1sum -c - \
 && unzip -q /tmp/ct.zip -d /tmp/ct && mv /tmp/ct/cmdline-tools $ANDROID_HOME/cmdline-tools/latest \
 && rm -rf /tmp/ct /tmp/ct.zip \
 && yes | sdkmanager --licenses > /dev/null \
 && sdkmanager --install "platforms;android-36" "build-tools;36.0.0" "build-tools;35.0.0" > /dev/null \
 && chown -R builder:builder $ANDROID_HOME $GRADLE_USER_HOME /opt/appblips

USER builder
COPY --chown=builder:builder prepare-template.js /opt/appblips/prepare-template.js
RUN CAPACITOR_VERSION=$CAPACITOR_VERSION node /opt/appblips/prepare-template.js

COPY --chown=builder:builder steps /opt/appblips/steps
WORKDIR /home/builder
