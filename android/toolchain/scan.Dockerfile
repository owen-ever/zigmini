# ClamAV scanner with fresh signatures, used to scan downloaded toolchain files and Gradle caches before use.
FROM alpine:3
RUN apk add --no-cache clamav clamav-libunrar && freshclam --quiet
ENTRYPOINT ["clamscan", "-r", "--infected", "--no-summary=no"]
