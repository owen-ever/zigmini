/** The fixture's stand-in for socket_auth: the first line must prove the engine's own agent folder as key root. */
export const FIXTURE_AUTH = "zgw_fixture_auth";

/**
 * A small RPC peer for installer lifecycle tests; real-engine QA covers registration inside OMO. With `requireAuth`
 * the peer drops a connection whose first line is not the fixture proof for its OMO_CODING_AGENT_DIR.
 */
export function engineHostSource(tools = ["zigmini_install_probe"], requireAuth = false): string {
	return `import { createServer } from "node:net";
if (process.argv.includes("--version")) { console.log("omo 1.0.0 (engine: senpi 1.0.0)"); process.exit(0); }
const socket = process.argv[process.argv.indexOf("--listen") + 1].slice(7);
const server = createServer((connection) => {
  let buffer = "";
  let authed = ${JSON.stringify(!requireAuth)};
  connection.on("data", (data) => {
    buffer += data.toString();
    let end;
    while ((end = buffer.indexOf("\\n")) !== -1) {
      const command = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
      if (!authed) {
        if (command.type !== "${FIXTURE_AUTH}" || command.keyRoot !== process.env.OMO_CODING_AGENT_DIR) { connection.destroy(); return; }
        authed = true;
        connection.write(JSON.stringify({type:"${FIXTURE_AUTH}_ok"}) + "\\n");
        continue;
      }
      let data;
      switch (command.type) {
        case "get_protocol_info": data = {mode:"multi"}; break;
        case "set_client_info": data = {}; break;
        case "open_session": data = {sessionId:"probe-session"}; break;
        case "extension_request": data = ${JSON.stringify(tools)}; break;
        case "close_session": data = {}; break;
        case "get_auth_providers": data = {providers:[{id:"zgw-fake",name:"Fake provider",authType:"api_key"}]}; break;
        case "login_cancel": data = {}; break;
        default: connection.write(JSON.stringify({type:"response",id:command.id,success:false,error:"unexpected-command"}) + "\\n"); continue;
      }
      connection.write(JSON.stringify({type:"response",id:command.id,success:true,data}) + "\\n");
    }
  });
});
server.listen(socket, () => console.error("senpi rpc listening on unix://" + socket));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
`;
}

/** A stand-in rpc-auth-client.js: proves the explicit key root and returns the socket after the peer accepts it. */
export function authModuleSource(failWith: string | null = null): string {
	return `import { createConnection } from "node:net";
import { once } from "node:events";
export async function connectAuthenticatedRpcSocket(path, _first, options) {
  ${failWith === null ? "" : `throw new Error(${JSON.stringify(failWith)});`}
  const socket = createConnection(path);
  await once(socket, "connect");
  socket.write(JSON.stringify({ type: "${FIXTURE_AUTH}", keyRoot: options.keyRoot }) + "\\n");
  const [line] = await once(socket, "data");
  if (!String(line).includes("${FIXTURE_AUTH}_ok")) throw new Error("fixture_auth_refused");
  return { socket, protocol: { success: true } };
}
`;
}
