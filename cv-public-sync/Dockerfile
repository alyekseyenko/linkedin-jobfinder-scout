FROM node:20-alpine
RUN apk add --no-cache git openssh-client ca-certificates
WORKDIR /tre
# Scripts live on mounted volume (alyekseyenko/cv repo). Job Hunter data mounted at /job-hunter.
ENV JOB_HUNTER_ROOT=/job-hunter
ENV CV_PUBLISH_INTERVAL_MS=3600000
ENV CV_USE_NEURAL=1
ENV CV_NEURAL_URL=http://neural-backend:3001/api/cv/neural
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]
