# Sourced by start.sh, deploy.sh and host/omo-bridge/restart.sh.
# The bridge loads these files only when it starts, so a running bridge keeps the code it started with.
bridge_source_hash() {
	find "$1/host/omo-bridge" -type f -name '*.ts' -print0 | sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1
}
