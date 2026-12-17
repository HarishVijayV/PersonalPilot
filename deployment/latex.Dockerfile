FROM alpine:3.21
RUN apk add --no-cache ca-certificates curl fontconfig ttf-dejavu libstdc++
RUN curl -fsSL 'https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.17.0/tectonic-0.17.0-x86_64-unknown-linux-musl.tar.gz' -o /tmp/tectonic.tgz \
 && echo '8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7  /tmp/tectonic.tgz' | sha256sum -c - \
 && tar -xzf /tmp/tectonic.tgz -C /usr/local/bin tectonic \
 && rm /tmp/tectonic.tgz
ENV XDG_CACHE_HOME=/opt/tex-cache
WORKDIR /warmup
COPY latex-warmup.tex /warmup/resume.tex
RUN tectonic --untrusted --keep-logs resume.tex \
 && sed 's/10pt/11pt/' resume.tex > eleven.tex \
 && tectonic --untrusted eleven.tex \
 && sed 's/10pt/12pt/' resume.tex > twelve.tex \
 && tectonic --untrusted twelve.tex \
 && printf '\\documentclass{article}\\usepackage{fontawesome}\\begin{document}Test\\end{document}\n' > resume.tex \
 && tectonic --untrusted resume.tex \
 && chmod -R a+rX /opt/tex-cache
COPY latex-fonts-warmup.tex /warmup/fonts.tex
RUN tectonic --untrusted /warmup/fonts.tex && chmod -R a+rX /opt/tex-cache
LABEL com.personalpilot.latex-revision="2"
WORKDIR /output
USER 10001:10001
ENTRYPOINT ["/bin/sh", "-c", "tectonic --untrusted --only-cached --outdir /output /input/resume.tex >&2 && cat /output/resume.pdf"]
