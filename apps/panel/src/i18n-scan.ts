import { readFileSync } from "node:fs";
import ts from "typescript";

/** Props and object keys whose string is read by a person. */
const SPOKEN = new Set(
  "label title description placeholder note hint empty alt aria-label searchPlaceholder clearLabel caption detail message confirmLabel".split(
    " ",
  ),
);
const TURKISH = /[çğıöşüâîûÇĞİÖŞÜÂÎÛ]/;
const LETTERS = /\p{L}{2}/u;
/** A sentence or a label: "Kaydet", "Devam et". Catches words without a Turkish letter. */
const WORDY = /^[A-ZÇĞİÖŞÜÂ][a-zçğıöşüâîû]+([ .…?!,:]|$)/;

function isCompared(node: ts.Node) {
  const p = node.parent;
  return (
    ts.isCaseClause(p) || (ts.isBinaryExpression(p) && /^[!=]==?$/.test(p.operatorToken.getText()))
  );
}

/** Written straight into the page: `{a && `…`}` between tags. */
function isShown(node: ts.Node) {
  let p: ts.Node = node.parent;
  while (
    ts.isBinaryExpression(p) ||
    ts.isConditionalExpression(p) ||
    ts.isParenthesizedExpression(p)
  )
    p = p.parent;
  return ts.isJsxExpression(p) && !ts.isJsxAttribute(p.parent);
}

/** Module names, types, comparisons and keys: strings no person reads. */
function isCode(node: ts.Node) {
  const p = node.parent;
  if (ts.isPropertyAssignment(p) && p.parent.parent && ts.isPropertyAssignment(p.parent.parent)) {
    if (p.parent.parent.name.getText() === "classNames") return true;
  }
  return (
    ts.isImportDeclaration(p) ||
    ts.isExportDeclaration(p) ||
    ts.isLiteralTypeNode(p) ||
    ts.isCaseClause(p) ||
    ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p)) && p.name === node) ||
    (ts.isBinaryExpression(p) && /^[!=]==?$/.test(p.operatorToken.getText()))
  );
}

/** `x.includes(t(…))`, `x === t(…)`, or a `t(…)` somewhere inside what is sent to the database. */
function isMatchedOrSaved(node: ts.Node) {
  if (isCompared(node)) return true;
  const p = node.parent;
  if (
    ts.isCallExpression(p) &&
    /\.(includes|startsWith|endsWith|indexOf|test|has)$/.test(p.expression.getText())
  )
    return true;
  for (let up = node.parent; up.parent; up = up.parent) {
    if (ts.isFunctionLike(up)) return false;
    if (ts.isCallExpression(up) && /\.(rpc|insert|update|upsert)$/.test(up.expression.getText()))
      return true;
  }
  return false;
}

/** Keys passed to t()/msg()/rich(), and texts that should have been but were not. */
export function scan(file: string) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const keys: string[] = [];
  const bare: string[] = [];
  /** Turkish text the code compares against: translating its source would silently break the branch. */
  const logic: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && /^(t|msg|rich|phrase)$/.test(node.expression.getText())) {
      const [first, , context] = node.arguments;
      const rich = node.expression.getText() === "rich";
      if (first && ts.isStringLiteralLike(first))
        keys.push(
          !rich && context && ts.isStringLiteralLike(context)
            ? `${first.text}|${context.text}`
            : first.text,
        );
      // A translated string must not be searched for in server text, or saved.
      if (node.expression.getText() === "t" && first && ts.isStringLiteralLike(first)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line;
        if (isMatchedOrSaved(node) && !source.text.split("\n")[line]!.includes("i18n-shown"))
          logic.push(`t(${first.text})`);
      }
      // The key and context are accounted for; variables may still hold bare text.
      // `t(x ? "A" : "B")` records no key, so it must show up as bare text.
      if (first && !ts.isStringLiteralLike(first)) visit(first);
      for (const a of node.arguments.slice(1, 2)) visit(a);
      return;
    }
    if (ts.isJsxText(node) && LETTERS.test(node.text)) bare.push(node.text.trim());
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      // Only the fixed parts of a template; its expressions are visited on their own.
      const text = ts.isTemplateExpression(node)
        ? [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ").trim()
        : node.text;
      const parent = node.parent;
      const name =
        ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent)
          ? parent.name.getText().replace(/["']/g, "")
          : "";
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line;
      const stored = source.text.split("\n")[line]!.includes("i18n-stored");
      // Comparing with a saved name is right: the line says so with i18n-stored.
      if (!stored && isCompared(node) && TURKISH.test(text)) logic.push(text);
      if (
        !stored &&
        !isCode(node) &&
        (TURKISH.test(text) ||
          WORDY.test(text) ||
          (SPOKEN.has(name) && LETTERS.test(text)) ||
          (isShown(node) && LETTERS.test(text)))
      )
        bare.push(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { keys, bare, logic };
}
