// How a page connects the to-do list of a work (web/worktodo.js) to the detail of a work (web/workpage.js). The list ships hidden and no
// shipped page loads it, so this text is not in web/: build.ts beside it adds it to the end of a copy of web/app.js. Every name that is
// not defined here is app.js's own. A page that takes the list in does these three things in its own code.
import { mountWorkTodo } from "./worktodo.js";
import workTodoStrings from "./i18n/worktodo.js";

// 1. The list's texts and its style sheet come with it.
registerStrings(workTodoStrings);
document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/worktodo.css" }));

// 2. The list is the second tab of a work's detail. It is mounted when its tab is chosen, for the work on screen, and closed when the
// tab, the detail or the work goes away: the gateway sends a list only to a page that has it open.
let workTodo = null;
const workTodoPane = {
	label: () => t("worktodo.tab"),
	mount(host, workId) {
		workTodo = mountWorkTodo(host, { t, send });
		workTodo.open(workId);
	},
	leave() {
		workTodo.close();
		workTodo = null;
	},
};
onLanguageChange(() => workTodo?.language());

// 3. Every frame of the socket goes to the list, and applyWaits is the place of app.js that sees them all. The first frame of a
// connection says whether this gateway has the feature open: only then the detail has the tab.
applyWaits.add((frame) => {
	if (frame.type === "state.snapshot") side.work.offer(frame.data.workTodo === true ? workTodoPane : null);
	workTodo?.frame(frame);
});
