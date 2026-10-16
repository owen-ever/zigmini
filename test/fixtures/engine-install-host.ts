/** A small RPC peer for installer lifecycle tests; real-engine QA covers registration inside OMO. */
export function engineHostSource(tools = ["zigmini_install_probe"]): string {
	return `import { createServer } from "node:net";
if (process.argv.includes("--version")) { console.log("omo 1.0.0 (engine: senpi 1.0.0)"); process.exit(0); }
const socket = process.argv[process.argv.indexOf("--listen") + 1].slice(7);
const server = createServer((connection) => {
  let buffer = "";
  connection.on("data", (data) => {
    buffer += data.toString();
    let end;
    while ((end = buffer.indexOf("\\n")) !== -1) {
      const command = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
      let data;
      switch (command.type) {
        case "get_protocol_info": data = {mode:"multi"}; break;
        case "set_client_info": data = {}; break;
        case "open_session": data = {sessionId:"probe-session"}; break;
        case "extension_request": data = ${JSON.stringify(tools)}; break;
        case "close_session": data = {}; break;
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
