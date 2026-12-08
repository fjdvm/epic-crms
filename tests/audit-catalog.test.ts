import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { auditModule, CRMS_ACTIONS } from "@/lib/audit-catalog";
import * as config from "@/lib/portal/config";

/**
 * #841: the audit-logs service refuses an Action it does not list with 400, and CREOMS's best-effort delivery only logs
 * that, so an unlisted Action is lost without anyone noticing. Every Action CREOMS can send must be in the copy of the
 * catalog in lib/audit-catalog.ts (and so in the service).
 */
const root = path.resolve(import.meta.dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) walk(rel, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(rel);
  }
  return out;
}

const DOTTED = /^[a-z_]+\.[a-z_]+$/;
/** Helpers that take the Action as a plain argument. */
const AUDIT_CALL = /^(audit\w*|audited|event|deny|refuse|spec|stockEvent)$/;
/** Approval request kinds (features/approvals/workflow.ts ApprovalAction) share the `action` key but are not Audit Events. */
const APPROVAL_KINDS = new Set(["product.price", "return.approve", "return.decline", "return.refund", "return.replace", "return.decide", "return.reopen"]);
/** Actions built at runtime, with every value they can take. A new template fails until it is listed here. */
const TEMPLATES: Record<string, string[]> = {
  "ticket.${}_changed": ["ticket.category_changed", "ticket.priority_changed"],
  "ticket.ai_${}_accepted": ["ticket.ai_category_accepted", "ticket.ai_priority_accepted"],
  "ticket.ai_${}_${}": ["ticket.ai_category_accepted", "ticket.ai_priority_accepted", "ticket.ai_category_changed", "ticket.ai_priority_changed"],
  "customer_task.${}": ["customer_task.created", "customer_task.done", "customer_task.reopened", "customer_task.due_date_changed", "customer_task.reassigned"],
  "return.${}": ["return.approved", "return.declined", "return.goods_received", "return.replaced"],
};

type Found = { file: string; action: string };

function scan(): { literals: Found[]; templates: Found[] } {
  const literals: Found[] = [];
  const templates: Found[] = [];
  const collect = (file: string, node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (DOTTED.test(node.text) && !APPROVAL_KINDS.has(node.text)) literals.push({ file, action: node.text });
    } else if (ts.isTemplateExpression(node)) {
      const shape = node.head.text + node.templateSpans.map((s) => "${}" + s.literal.text).join("");
      if (/^[a-z_]+\./.test(shape)) templates.push({ file, action: shape });
    } else if (ts.isConditionalExpression(node)) {
      collect(file, node.whenTrue);
      collect(file, node.whenFalse);
    }
  };
  for (const file of ["features", "lib", "app"].flatMap((dir) => walk(dir))) {
    const sf = ts.createSourceFile(file, readFileSync(path.join(root, file), "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === "action") collect(file, node.initializer);
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "action" && node.initializer) collect(file, node.initializer);
      if (ts.isCallExpression(node)) {
        const callee = ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";
        if (AUDIT_CALL.test(callee)) for (const arg of node.arguments) collect(file, arg);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return { literals, templates };
}

const { literals, templates } = scan();

describe("Audit Event Actions are in the audit-logs catalog", () => {
  it("scans the real source (guards the guard)", () => {
    const actions = literals.map((f) => f.action);
    expect(actions).toContain("order.confirmed");
    expect(actions).toContain("approval.requested");
    expect(actions).toContain("refund.retried");
    expect(templates.map((t) => t.action)).toContain("customer_task.${}");
  });

  it("every literal Action is listed", () => {
    const missing = literals.filter((f) => !CRMS_ACTIONS.has(f.action)).map((f) => `${f.file}: ${f.action}`);
    expect([...new Set(missing)]).toEqual([]);
  });

  it("every Action built at runtime is a known template whose values are listed", () => {
    expect([...new Set(templates.map((t) => t.action).filter((shape) => !(shape in TEMPLATES)))]).toEqual([]);
    expect(Object.values(TEMPLATES).flat().filter((action) => !CRMS_ACTIONS.has(action))).toEqual([]);
  });

  it("every CREOMS Module name reaches the log under a Module the service accepts", () => {
    const modules = Object.entries(config).filter(([name, value]) => name.endsWith("_MODULE") && typeof value === "string");
    expect(modules.length).toBeGreaterThan(5);
    expect(modules.filter(([, value]) => !auditModule(value as string)).map(([name]) => name)).toEqual([]);
    expect(auditModule("Senior/PWD")).toBe("Management");
    expect(auditModule("Portal Settings")).toBe("Management");
    expect(auditModule("Not a Module")).toBeUndefined();
  });
});
