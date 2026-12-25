# Tek imaj: arayüz derlenir, Java uygulamasının içine konur, tek port ikisini de sunar.

FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend .
RUN npm run build

FROM maven:3.9-eclipse-temurin-17 AS app
WORKDIR /app
COPY backend/pom.xml .
RUN mvn -B -q dependency:go-offline
COPY backend/src src
COPY --from=web /web/dist src/main/resources/static
RUN mvn -B -q package -DskipTests

FROM eclipse-temurin:17-jre-alpine
RUN adduser -D netwatch
USER netwatch
COPY --from=app /app/target/netwatch.jar /netwatch.jar
# Konteynerin dışından ulaşılsın. Ağa açılıp açılmayacağına docker-compose.yml karar verir.
ENV NETWATCH_ADDRESS=0.0.0.0
EXPOSE 8090
HEALTHCHECK --interval=5s --timeout=3s --start-period=60s \
    CMD wget -qO /dev/null http://127.0.0.1:8090/actuator/health
CMD ["java", "-jar", "/netwatch.jar"]
