# home-vision FINAL (Fable) digest
- Answer: HA = device hub, Frigate 0.17 = camera/NVR; thin gateway turns MQTT + HA WS into a text-only event schema; brain never sees video; images only via logged vlm.query (local MLX VLM default). VLM event-gated only.
- Event contract: {id, ts, source, type (object.*, review.*, presence.*, zone.*, voice.*, desk.*), area, camera, label, zones, description, review_summary{severity}, snapshot_ref (LAN URL, never bytes)}; commands ha.call, satellite.announce/ask_question, hud.render, vlm.query(policy local|cloud_allowed).
- Tiers: T0 NPU detection/presence (continuous, free), T1 event-gated GenAI descriptions (local), T2 on-demand VLM; cloud only per-camera policy; ~$0.0003-0.0005 per cloud query.
- Designs: A everything on Mac (OrbStack: HA Container+Mosquitto+Frigate arm64; Apple Silicon detector on host; port 5000 remap; no USB passthrough) vs B always-on HAOS box + Mac brain. RECOMMEND A now, B when Mac sleep/USB radio forces it (3 URLs change). D (no HA) rejected.
- Privacy: camera VLAN no internet; local GenAI default; cloud provider named + scoped; no image bytes on bus; Voice PE hardware mic cut.
- Export/restore: git repo (compose, frigate config w/ env secrets, ha YAML, esphome yaml, detector plist, mlx args) + data (HA encrypted backup, frigate.db); runbook incl. re-grant macOS Local Network + Camera permissions.
## EXPAND (ids): VLM M4 benchmark (DONE by lead: 3B ~3 s/frame); HA Container mDNS under OrbStack (open, flagged risk); Continuity Camera enumeration; Scrypted pricing; gateway schema JSON Schema.
