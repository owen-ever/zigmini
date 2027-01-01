import ts from "typescript-tsserver";

/**
 * Improvement 700: finds every place a source file starts a program and says whether the call passes `windowsHide: true`,
 * without which Windows opens a console window. It reads the syntax tree (typescript-tsserver is the TypeScript package with
 * the parser API; `typescript` 7 has none). A use it cannot follow is a problem too, so a site never drops out unseen.
 */
export interface SpawnSite {
	readonly line: number; readonly name: string; readonly problem: "missing" | "untracked" | null;
	/** The program gets no console on any platform: on Windows, each program that it starts then opens a window unless it hides it. */
	readonly detached: boolean;
}

const BUN_KINDS = new Set(["spawn", "spawnSync"]);
export const CHILD_PROCESS_KINDS = ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"] as const;
const MODULES: Readonly<Record<string, ReadonlySet<string>>> = {
	"node:child_process": new Set(CHILD_PROCESS_KINDS), child_process: new Set(CHILD_PROCESS_KINDS), bun: BUN_KINDS,
};

export function findSpawnSites(file: string, text: string): SpawnSite[] {
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
	/** Local names of a starting function, and of a module that holds some. */
	const functions = new Set<string>();
	const modules = new Map<string, ReadonlySet<string>>([["Bun", BUN_KINDS]]);
	const constants = new Map<string, ts.Expression | null>();
	const nodes: ts.Node[] = [];
	const collect = (node: ts.Node): void => { nodes.push(node); ts.forEachChild(node, collect); };
	collect(source);

	/** The module whose starting functions `node` holds: Bun, globalThis.Bun, a namespace import, require() or import(). */
	const moduleOf = (node: ts.Expression): ReadonlySet<string> | undefined => {
		const inner = unwrap(node);
		if (ts.isIdentifier(inner)) return modules.get(inner.text);
		if (ts.isPropertyAccessExpression(inner)) return inner.getText(source) === "globalThis.Bun" ? BUN_KINDS : undefined;
		if (ts.isAwaitExpression(inner)) return moduleOf(inner.expression);
		const target = ts.isCallExpression(inner) ? inner.arguments[0] : undefined;
		if (!ts.isCallExpression(inner) || target === undefined || !ts.isStringLiteralLike(target)) return undefined;
		return inner.expression.kind === ts.SyntaxKind.ImportKeyword || inner.expression.getText(source) === "require" ? MODULES[target.text] : undefined;
	};
	/** Whether `node` itself names a starting function. */
	const names = (node: ts.Node): boolean => {
		if (ts.isIdentifier(node)) return functions.has(node.text);
		if (ts.isPropertyAccessExpression(node)) return moduleOf(node.expression)?.has(node.name.text) === true;
		return ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
			&& moduleOf(node.expression)?.has(node.argumentExpression.text) === true;
	};
	/** Whether `node` can evaluate to a starting function: a name, a fallback or choice with one, or promisify() of one. */
	const starts = (node: ts.Node): boolean => {
		if (names(node)) return true;
		if (isWrapper(node)) return starts(node.expression);
		if (ts.isBinaryExpression(node)) return FALLBACKS.has(node.operatorToken.kind) && (starts(node.left) || starts(node.right));
		if (ts.isConditionalExpression(node)) return starts(node.whenTrue) || starts(node.whenFalse);
		return ts.isCallExpression(node) && /(?:^|\.)promisify$/.test(node.expression.getText(source)) && node.arguments.some(starts);
	};

	for (const node of nodes) {
		if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
			const kinds = MODULES[node.moduleSpecifier.text];
			const clause = node.importClause;
			if (kinds === undefined || clause === undefined) continue;
			if (clause.name) modules.set(clause.name.text, kinds);
			if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) modules.set(clause.namedBindings.name.text, kinds);
			else for (const item of clause.namedBindings?.elements ?? []) if (kinds.has((item.propertyName ?? item.name).text)) functions.add(item.name.text);
		} else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
			// A name declared twice or reassignable is not followed.
			const fixed = (ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) !== 0 && !constants.has(node.name.text);
			constants.set(node.name.text, fixed ? node.initializer ?? null : null);
		}
	}
	// A name can come from another name, so the pass repeats until it finds no new one.
	for (let known = -1; known !== functions.size + modules.size;) {
		known = functions.size + modules.size;
		for (const node of nodes) {
			if (!(ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) || node.initializer === undefined) continue;
			const kinds = moduleOf(node.initializer);
			if (ts.isIdentifier(node.name)) {
				if (starts(node.initializer)) functions.add(node.name.text);
				if (kinds) modules.set(node.name.text, kinds);
			} else if (kinds && ts.isObjectBindingPattern(node.name)) {
				for (const item of node.name.elements) {
					if (ts.isIdentifier(item.name) && kinds.has((item.propertyName ?? item.name).getText(source))) functions.add(item.name.text);
				}
			}
		}
	}

	/** Whether an options expression sets `option` to true; undefined when it does not say it in every case. */
	const says = (option: "windowsHide" | "detached", node: ts.Expression, seen: ReadonlySet<string> = new Set()): boolean | undefined => {
		const inner = unwrap(node);
		if (ts.isIdentifier(inner)) {
			const value = constants.get(inner.text);
			return value && !seen.has(inner.text) ? says(option, value, new Set([...seen, inner.text])) : undefined;
		}
		if (ts.isConditionalExpression(inner)) {
			const [a, b] = [says(option, inner.whenTrue, seen), says(option, inner.whenFalse, seen)];
			return a === b ? a : a === false || b === false ? false : undefined;
		}
		if (!ts.isObjectLiteralExpression(inner)) return undefined;
		let result: boolean | undefined;
		for (const item of inner.properties) {
			if (ts.isSpreadAssignment(item)) result = says(option, item.expression, seen) ?? result;
			else if (item.name?.getText(source).replace(/["']/g, "") === option) result = ts.isPropertyAssignment(item) && item.initializer.kind === ts.SyntaxKind.TrueKeyword;
		}
		return result;
	};

	const sites: SpawnSite[] = [];
	const add = (node: ts.Node, problem: SpawnSite["problem"], detached = false) => sites.push({
		line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, name: node.getText(source), problem, detached,
	});
	for (const node of nodes) {
		// Bun's shell takes no options, so a program it starts cannot be told to hide.
		if (ts.isTaggedTemplateExpression(node) && node.tag.getText(source) === "Bun.$") add(node.tag, "missing");
		if (!names(node) || isDeclaredName(node)) continue;
		let use = node;
		while (starts(use.parent)) use = use.parent;
		const parent = use.parent;
		if (ts.isCallExpression(parent) && parent.expression === use) {
			const set = (option: "windowsHide" | "detached") => parent.arguments.some((argument) => says(option, argument) === true);
			add(use, set("windowsHide") ? null : "missing", set("detached"));
		}
		else if (!((ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isBindingElement(parent)) && parent.initializer === use && ts.isIdentifier(parent.name))) add(use, "untracked");
	}
	return sites;
}

const FALLBACKS = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken]);

type Wrapper = ts.ParenthesizedExpression | ts.AsExpression | ts.SatisfiesExpression | ts.NonNullExpression;
function isWrapper(node: ts.Node): node is Wrapper {
	return ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node);
}

function unwrap(node: ts.Expression): ts.Expression {
	return isWrapper(node) ? unwrap(node.expression) : node;
}

/** A name that declares, imports, labels a property or stands in a type: not a use of the function. */
function isDeclaredName(node: ts.Node): boolean {
	const parent = node.parent;
	if (ts.isImportSpecifier(parent) || ts.isTypeQueryNode(parent) || ts.isTypeReferenceNode(parent)) return true;
	if (ts.isPropertyAccessExpression(parent) || ts.isQualifiedName(parent)) return node !== (ts.isQualifiedName(parent) ? null : parent.expression);
	if (ts.isBindingElement(parent)) return parent.initializer !== node;
	return !ts.isShorthandPropertyAssignment(parent) && (parent as { readonly name?: ts.Node }).name === node;
}
