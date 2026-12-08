"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ToolShell from "../ToolShell";

/* ============================================================================
 * JSON Schema Validation Engine (draft-07 style, with a few 2019-09 keywords)
 * ========================================================================== */

type JsonValue = unknown;

interface Issue {
  path: string;
  keyword: string;
  message: string;
}

interface Stats {
  nodes: number;
  keys: number;
  arrays: number;
  depth: number;
  bytes: number;
}

interface Ctx {
  root: unknown;
  errors: Issue[];
  warnings: Issue[];
}

const SUPPORTED_KEYWORDS = new Set([
  "$schema", "$id", "$ref", "$comment", "$anchor", "$vocabulary",
  "$defs", "definitions",
  "title", "description", "default", "examples", "readOnly", "writeOnly", "deprecated",
  "type", "enum", "const",
  "multipleOf", "maximum", "exclusiveMaximum", "minimum", "exclusiveMinimum",
  "maxLength", "minLength", "pattern", "format",
  "items", "additionalItems", "contains", "minContains", "maxContains",
  "uniqueItems", "maxItems", "minItems",
  "properties", "patternProperties", "additionalProperties",
  "required", "minProperties", "maxProperties",
  "dependencies", "dependentRequired", "dependentSchemas", "propertyNames",
  "allOf", "anyOf", "oneOf", "not", "if", "then", "else",
]);

const PARTIAL_KEYWORDS = new Set([
  "unevaluatedProperties", "unevaluatedItems",
  "$recursiveRef", "$dynamicRef",
  "contentEncoding", "contentMediaType", "contentSchema",
  "discriminator",
]);

/* ---------- Primitive helpers ---------- */

function typeOf(v: JsonValue): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function matchesType(v: JsonValue, t: string): boolean {
  switch (t) {
    case "null": return v === null;
    case "boolean": return typeof v === "boolean";
    case "string": return typeof v === "string";
    case "number": return typeof v === "number" && Number.isFinite(v);
    case "integer": return typeof v === "number" && Number.isInteger(v);
    case "array": return Array.isArray(v);
    case "object": return v !== null && typeof v === "object" && !Array.isArray(v);
    default: return false;
  }
}

function deepEqual(a: JsonValue, b: JsonValue): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqual((a as Record<string, JsonValue>)[k], (b as Record<string, JsonValue>)[k])) return false;
    }
    return true;
  }
  return false;
}

function stableStringify(v: JsonValue): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const obj = v as Record<string, JsonValue>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function propertyPath(base: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${base}.${key}` : `${base}[${JSON.stringify(key)}]`;
}

function testPattern(pattern: string, value: string): { ok: boolean; invalid?: boolean } {
  try {
    try { return { ok: new RegExp(pattern, "u").test(value) }; }
    catch { return { ok: new RegExp(pattern).test(value) }; }
  } catch { return { ok: false, invalid: true }; }
}

/* ---------- $ref resolution ---------- */

function resolveRef(root: unknown, ref: string): unknown {
  if (!ref.startsWith("#")) throw new Error(`Only local $ref values (starting with "#") are supported.`);
  if (ref === "#") return root;
  const ptr = ref.slice(1);
  if (!ptr.startsWith("/")) throw new Error(`Invalid JSON Pointer in $ref: ${ref}`);
  const tokens = ptr.slice(1).split("/").map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));
  let cur: unknown = root;
  for (const token of tokens) {
    if (cur && typeof cur === "object" && token in (cur as object)) cur = (cur as Record<string, unknown>)[token];
    else throw new Error(`Unable to resolve $ref "${ref}" (missing segment "${token}").`);
  }
  return cur;
}

/* ---------- Format validation ---------- */

function checkFormat(value: string, format: string): boolean {
  switch (format) {
    case "email": return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    case "idn-email": return /^[^\s@]+@[^\s@]+$/.test(value);
    case "hostname": return /^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(value);
    case "ipv4": return /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(value);
    case "ipv6": return /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|::1|::|([0-9a-fA-F]{1,4}:){1,7}:|:((:[0-9a-fA-F]{1,4}){1,7})|([0-9a-fA-F]{1,4}:){1,4}:(([0-9a-fA-F]{1,4}:){0,3}[0-9a-fA-F]{1,4}))$/.test(value);
    case "uri": try { new URL(value); return true; } catch { return false; }
    case "uri-reference": try { new URL(value, "http://example.invalid/"); return true; } catch { return false; }
    case "uri-template": return true;
    case "date": return /^\d{4}-\d{2}-\d{2}$/.test(value);
    case "time": return /^\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/i.test(value);
    case "date-time": return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/i.test(value);
    case "uuid": return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    case "regex": try { new RegExp(value); return true; } catch { return false; }
    case "json-pointer": return /^(?:\/(?:[^~/]|~0|~1)*)*$/.test(value);
    case "relative-json-pointer": return /^(?:0|[1-9]\d*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$/.test(value);
    default: return true;
  }
}

/* ---------- Core validator ---------- */

function addError(ctx: Ctx, path: string, keyword: string, message: string): void {
  ctx.errors.push({ path, keyword, message });
}

function validate(value: JsonValue, schema: unknown, ctx: Ctx, path: string, refStack: Set<string>): void {
  if (schema === true) return;
  if (schema === false) { addError(ctx, path, "false", "No value is allowed here."); return; }
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    addError(ctx, path, "schema", "Schema must be an object or a boolean.");
    return;
  }
  const rule = schema as Record<string, unknown>;

  /* $ref (draft-07 semantics, plus sibling keywords for 2019+ comfort) */
  if (typeof rule.$ref === "string") {
    const key = `${rule.$ref}@${path}`;
    if (refStack.has(key)) return; // cycle guard
    let resolved: unknown;
    try { resolved = resolveRef(ctx.root, rule.$ref); }
    catch (e) { addError(ctx, path, "$ref", e instanceof Error ? e.message : "Unable to resolve $ref."); return; }
    const nextStack = new Set(refStack);
    nextStack.add(key);
    validate(value, resolved, ctx, path, nextStack);
  }

  /* type */
  if (rule.type !== undefined) {
    const types = Array.isArray(rule.type) ? rule.type : [rule.type];
    const ok = types.some((t) => typeof t === "string" && matchesType(value, t));
    if (!ok) {
      addError(ctx, path, "type", `Expected ${types.join(" | ")}, received ${typeOf(value)}.`);
      return;
    }
  }

  /* const / enum */
  if ("const" in rule && !deepEqual(value, rule.const)) {
    addError(ctx, path, "const", `Value must equal ${JSON.stringify(rule.const)}.`);
  }
  if (Array.isArray(rule.enum) && !rule.enum.some((c) => deepEqual(c, value))) {
    addError(ctx, path, "enum", "Value is not one of the allowed enum options.");
  }

  /* numbers */
  if (typeof value === "number" && Number.isFinite(value)) {
    if (typeof rule.multipleOf === "number" && rule.multipleOf > 0) {
      const q = value / rule.multipleOf;
      if (Math.abs(q - Math.round(q)) > 1e-9) addError(ctx, path, "multipleOf", `Must be a multiple of ${rule.multipleOf}.`);
    }
    if (typeof rule.minimum === "number" && value < rule.minimum) addError(ctx, path, "minimum", `Must be ≥ ${rule.minimum}.`);
    if (typeof rule.maximum === "number" && value > rule.maximum) addError(ctx, path, "maximum", `Must be ≤ ${rule.maximum}.`);
    if (typeof rule.exclusiveMinimum === "number" && value <= rule.exclusiveMinimum) addError(ctx, path, "exclusiveMinimum", `Must be > ${rule.exclusiveMinimum}.`);
    if (typeof rule.exclusiveMaximum === "number" && value >= rule.exclusiveMaximum) addError(ctx, path, "exclusiveMaximum", `Must be < ${rule.exclusiveMaximum}.`);
  }

  /* strings */
  if (typeof value === "string") {
    const len = Array.from(value).length;
    if (typeof rule.minLength === "number" && len < rule.minLength) addError(ctx, path, "minLength", `Must contain at least ${rule.minLength} characters.`);
    if (typeof rule.maxLength === "number" && len > rule.maxLength) addError(ctx, path, "maxLength", `Must contain no more than ${rule.maxLength} characters.`);
    if (typeof rule.pattern === "string") {
      const r = testPattern(rule.pattern, value);
      if (r.invalid) addError(ctx, path, "pattern", "The schema pattern is an invalid regular expression.");
      else if (!r.ok) addError(ctx, path, "pattern", `Does not match required pattern ${rule.pattern}.`);
    }
    if (typeof rule.format === "string" && !checkFormat(value, rule.format)) {
      addError(ctx, path, "format", `Does not match format "${rule.format}".`);
    }
  }

  /* arrays */
  if (Array.isArray(value)) {
    if (typeof rule.minItems === "number" && value.length < rule.minItems) addError(ctx, path, "minItems", `Must contain at least ${rule.minItems} item(s).`);
    if (typeof rule.maxItems === "number" && value.length > rule.maxItems) addError(ctx, path, "maxItems", `Must contain no more than ${rule.maxItems} item(s).`);
    if (rule.uniqueItems === true) {
      const seen = new Set<string>();
      for (let i = 0; i < value.length; i++) {
        const key = stableStringify(value[i]);
        if (seen.has(key)) { addError(ctx, path, "uniqueItems", `Duplicate item at index ${i}.`); break; }
        seen.add(key);
      }
    }
    if (rule.items !== undefined) {
      if (Array.isArray(rule.items)) {
        for (let i = 0; i < value.length; i++) {
          const itemSchema = i < rule.items.length ? rule.items[i] : rule.additionalItems;
          if (itemSchema === false) { addError(ctx, `${path}[${i}]`, "additionalItems", "Additional items are not allowed."); continue; }
          if (itemSchema !== undefined) validate(value[i], itemSchema, ctx, `${path}[${i}]`, refStack);
        }
      } else {
        for (let i = 0; i < value.length; i++) validate(value[i], rule.items, ctx, `${path}[${i}]`, refStack);
      }
    }
    if (rule.contains !== undefined) {
      let count = 0;
      for (let i = 0; i < value.length; i++) {
        const sub: Ctx = { root: ctx.root, errors: [], warnings: [] };
        validate(value[i], rule.contains, sub, `${path}[${i}]`, refStack);
        if (sub.errors.length === 0) count++;
      }
      const minC = typeof rule.minContains === "number" ? rule.minContains : 1;
      const maxC = typeof rule.maxContains === "number" ? rule.maxContains : Infinity;
      if (count < minC) addError(ctx, path, "contains", `Must contain at least ${minC} matching item(s); found ${count}.`);
      if (count > maxC) addError(ctx, path, "maxContains", `Must contain at most ${maxC} matching item(s); found ${count}.`);
    }
  }

  /* objects */
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, JsonValue>;
    const keys = Object.keys(obj);
    if (typeof rule.minProperties === "number" && keys.length < rule.minProperties) addError(ctx, path, "minProperties", `Must have at least ${rule.minProperties} properties.`);
    if (typeof rule.maxProperties === "number" && keys.length > rule.maxProperties) addError(ctx, path, "maxProperties", `Must have no more than ${rule.maxProperties} properties.`);

    if (Array.isArray(rule.required)) {
      for (const key of rule.required) {
        if (typeof key === "string" && !Object.prototype.hasOwnProperty.call(obj, key)) {
          addError(ctx, path, "required", `Required property "${key}" is missing.`);
        }
      }
    }

    const known = new Set<string>();
    if (rule.properties && typeof rule.properties === "object" && !Array.isArray(rule.properties)) {
      for (const [key, childSchema] of Object.entries(rule.properties as Record<string, unknown>)) {
        known.add(key);
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
          validate(obj[key], childSchema, ctx, propertyPath(path, key), refStack);
        }
      }
    }

    const patternMatched = new Set<string>();
    if (rule.patternProperties && typeof rule.patternProperties === "object" && !Array.isArray(rule.patternProperties)) {
      for (const [pattern, childSchema] of Object.entries(rule.patternProperties as Record<string, unknown>)) {
        const r = testPattern(pattern, "");
        if (r.invalid) { addError(ctx, path, "patternProperties", `Invalid regular expression: ${pattern}`); continue; }
        let re: RegExp;
        try { re = new RegExp(pattern, "u"); } catch { re = new RegExp(pattern); }
        for (const key of keys) {
          if (re.test(key)) {
            patternMatched.add(key);
            validate(obj[key], childSchema, ctx, propertyPath(path, key), refStack);
          }
        }
      }
    }

    if (rule.additionalProperties !== undefined) {
      for (const key of keys) {
        if (known.has(key) || patternMatched.has(key)) continue;
        if (rule.additionalProperties === false) {
          addError(ctx, path, "additionalProperties", `Property "${key}" is not allowed.`);
        } else if (rule.additionalProperties !== true) {
          validate(obj[key], rule.additionalProperties, ctx, propertyPath(path, key), refStack);
        }
      }
    }

    if (rule.dependencies && typeof rule.dependencies === "object" && !Array.isArray(rule.dependencies)) {
      for (const [key, dep] of Object.entries(rule.dependencies as Record<string, unknown>)) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
        if (Array.isArray(dep)) {
          for (const req of dep) {
            if (typeof req === "string" && !Object.prototype.hasOwnProperty.call(obj, req)) {
              addError(ctx, path, "dependencies", `Property "${key}" requires "${req}".`);
            }
          }
        } else if (dep && typeof dep === "object") {
          validate(value, dep, ctx, path, refStack);
        }
      }
    }

    if (rule.dependentRequired && typeof rule.dependentRequired === "object" && !Array.isArray(rule.dependentRequired)) {
      for (const [key, deps] of Object.entries(rule.dependentRequired as Record<string, unknown>)) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
        if (Array.isArray(deps)) {
          for (const req of deps) {
            if (typeof req === "string" && !Object.prototype.hasOwnProperty.call(obj, req)) {
              addError(ctx, path, "dependentRequired", `Property "${key}" requires "${req}".`);
            }
          }
        }
      }
    }

    if (rule.dependentSchemas && typeof rule.dependentSchemas === "object" && !Array.isArray(rule.dependentSchemas)) {
      for (const [key, dep] of Object.entries(rule.dependentSchemas as Record<string, unknown>)) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
        validate(value, dep, ctx, path, refStack);
      }
    }

    if (rule.propertyNames !== undefined) {
      for (const key of keys) {
        validate(key, rule.propertyNames, ctx, `${path}{${JSON.stringify(key)}}`, refStack);
      }
    }
  }

  /* combinators */
  if (Array.isArray(rule.allOf)) {
    for (const branch of rule.allOf) validate(value, branch, ctx, path, refStack);
  }

  if (Array.isArray(rule.anyOf)) {
    const branches = rule.anyOf.map((branch) => {
      const sub: Ctx = { root: ctx.root, errors: [], warnings: [] };
      validate(value, branch, sub, path, refStack);
      return sub;
    });
    if (!branches.some((b) => b.errors.length === 0)) {
      addError(ctx, path, "anyOf", "Value does not match any of the anyOf schemas.");
    }
  }

  if (Array.isArray(rule.oneOf)) {
    const branches = rule.oneOf.map((branch) => {
      const sub: Ctx = { root: ctx.root, errors: [], warnings: [] };
      validate(value, branch, sub, path, refStack);
      return sub;
    });
    const matching = branches.filter((b) => b.errors.length === 0).length;
    if (matching !== 1) {
      if (matching === 0) addError(ctx, path, "oneOf", "Value does not match any of the oneOf schemas.");
      else addError(ctx, path, "oneOf", `Value matches ${matching} oneOf schemas; exactly one is required.`);
    }
  }

  if (rule.not !== undefined) {
    const sub: Ctx = { root: ctx.root, errors: [], warnings: [] };
    validate(value, rule.not, sub, path, refStack);
    if (sub.errors.length === 0) addError(ctx, path, "not", "Value must not match the schema in \"not\".");
  }

  if (rule.if !== undefined) {
    const sub: Ctx = { root: ctx.root, errors: [], warnings: [] };
    validate(value, rule.if, sub, path, refStack);
    const condPassed = sub.errors.length === 0;
    if (condPassed && rule.then !== undefined) validate(value, rule.then, ctx, path, refStack);
    if (!condPassed && rule.else !== undefined) validate(value, rule.else, ctx, path, refStack);
  }
}

/* ---------- Schema keyword walker (warnings only) ---------- */

function collectWarnings(schema: unknown, ctx: Ctx, path = "$", visited = new WeakSet<object>()): void {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return;
  if (visited.has(schema as object)) return;
  visited.add(schema as object);
  const rule = schema as Record<string, unknown>;

  for (const key of Object.keys(rule)) {
    if (PARTIAL_KEYWORDS.has(key)) {
      ctx.warnings.push({ path, keyword: key, message: `"${key}" is not evaluated by this validator.` });
    } else if (!SUPPORTED_KEYWORDS.has(key)) {
      ctx.warnings.push({ path, keyword: key, message: `Unknown keyword "${key}" — not evaluated.` });
    }
  }

  const walk = (child: unknown, childPath: string) => collectWarnings(child, ctx, childPath, visited);

  if (rule.properties && typeof rule.properties === "object" && !Array.isArray(rule.properties)) {
    for (const [k, v] of Object.entries(rule.properties as Record<string, unknown>)) walk(v, propertyPath(`${path}.properties`, k));
  }
  if (rule.patternProperties && typeof rule.patternProperties === "object" && !Array.isArray(rule.patternProperties)) {
    for (const [k, v] of Object.entries(rule.patternProperties as Record<string, unknown>)) walk(v, `${path}.patternProperties[${JSON.stringify(k)}]`);
  }
  if (rule.additionalProperties && typeof rule.additionalProperties === "object") walk(rule.additionalProperties, `${path}.additionalProperties`);
  if (rule.additionalItems && typeof rule.additionalItems === "object") walk(rule.additionalItems, `${path}.additionalItems`);
  if (rule.items) {
    if (Array.isArray(rule.items)) rule.items.forEach((v, i) => walk(v, `${path}.items[${i}]`));
    else walk(rule.items, `${path}.items`);
  }
  if (rule.contains) walk(rule.contains, `${path}.contains`);
  if (rule.not) walk(rule.not, `${path}.not`);
  if (rule.if) walk(rule.if, `${path}.if`);
  if (rule.then) walk(rule.then, `${path}.then`);
  if (rule.else) walk(rule.else, `${path}.else`);
  if (rule.propertyNames) walk(rule.propertyNames, `${path}.propertyNames`);
  if (Array.isArray(rule.allOf)) rule.allOf.forEach((v, i) => walk(v, `${path}.allOf[${i}]`));
  if (Array.isArray(rule.anyOf)) rule.anyOf.forEach((v, i) => walk(v, `${path}.anyOf[${i}]`));
  if (Array.isArray(rule.oneOf)) rule.oneOf.forEach((v, i) => walk(v, `${path}.oneOf[${i}]`));
  if (rule.dependencies && typeof rule.dependencies === "object" && !Array.isArray(rule.dependencies)) {
    for (const [k, v] of Object.entries(rule.dependencies as Record<string, unknown>)) if (v && typeof v === "object" && !Array.isArray(v)) walk(v, `${path}.dependencies.${k}`);
  }
  if (rule.dependentSchemas && typeof rule.dependentSchemas === "object" && !Array.isArray(rule.dependentSchemas)) {
    for (const [k, v] of Object.entries(rule.dependentSchemas as Record<string, unknown>)) walk(v, `${path}.dependentSchemas.${k}`);
  }
  if (rule.definitions && typeof rule.definitions === "object" && !Array.isArray(rule.definitions)) {
    for (const [k, v] of Object.entries(rule.definitions as Record<string, unknown>)) walk(v, `${path}.definitions.${k}`);
  }
  if (rule.$defs && typeof rule.$defs === "object" && !Array.isArray(rule.$defs)) {
    for (const [k, v] of Object.entries(rule.$defs as Record<string, unknown>)) walk(v, `${path}.$defs.${k}`);
  }
}

/* ---------- Stats & inference ---------- */

function computeStats(value: JsonValue): Stats {
  let nodes = 0, keys = 0, arrays = 0, depth = 0;
  const walk = (v: JsonValue, d: number) => {
    nodes++;
    if (d > depth) depth = d;
    if (Array.isArray(v)) { arrays++; v.forEach((i) => walk(i, d + 1)); }
    else if (v && typeof v === "object") {
      const ks = Object.keys(v as object);
      keys += ks.length;
      ks.forEach((k) => walk((v as Record<string, JsonValue>)[k], d + 1));
    }
  };
  walk(value, 1);
  return { nodes, keys, arrays, depth, bytes: 0 };
}

function sortKeysDeep(v: JsonValue): JsonValue {
  if (Array.isArray(v)) return v.map(sortKeysDeep);
  if (v && typeof v === "object") {
    const out: Record<string, JsonValue> = {};
    for (const k of Object.keys(v as object).sort()) out[k] = sortKeysDeep((v as Record<string, JsonValue>)[k]);
    return out;
  }
  return v;
}

function inferSchema(value: JsonValue): unknown {
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) {
    if (value.length === 0) return { type: "array" };
    const items = mergeSchemas(value.map(inferSchema));
    return { type: "array", items };
  }
  if (typeof value === "object") {
    const properties: Record<string, unknown> = {};
    const obj = value as Record<string, JsonValue>;
    for (const k of Object.keys(obj)) properties[k] = inferSchema(obj[k]);
    return { type: "object", properties, required: Object.keys(obj), additionalProperties: false };
  }
  if (typeof value === "number") return { type: Number.isInteger(value) ? "integer" : "number" };
  if (typeof value === "string") return { type: "string" };
  if (typeof value === "boolean") return { type: "boolean" };
  return {};
}

function mergeSchemas(schemas: unknown[]): unknown {
  const uniq: unknown[] = [];
  for (const s of schemas) {
    if (!uniq.some((u) => JSON.stringify(u) === JSON.stringify(s))) uniq.push(s);
  }
  if (uniq.length === 0) return {};
  if (uniq.length === 1) return uniq[0];
  return { anyOf: uniq };
}

/* ---------- Error message parsing ---------- */

function parseErrorMessage(error: unknown, source: string): string {
  const raw = error instanceof Error ? error.message : "Invalid JSON.";
  const posMatch = /position\s+(\d+)/i.exec(raw);
  const lineMatch = /line\s+(\d+)/i.exec(raw);
  const colMatch = /column\s+(\d+)/i.exec(raw);
  if (lineMatch && colMatch) return raw;
  if (!posMatch) return raw;
  const offset = Number(posMatch[1]);
  const before = source.slice(0, offset);
  const line = before.split("\n").length;
  const column = offset - before.lastIndexOf("\n");
  const cleaned = raw.replace(/\s*at position\s+\d+/i, "").replace(/\s*in JSON\s*$/i, "");
  return `${cleaned} (line ${line}, column ${column}).`;
}

/* ---------- Samples ---------- */

interface Sample {
  id: string;
  name: string;
  data: string;
  schema: string;
}

const SAMPLES: Sample[] = [
  {
    id: "user",
    name: "User profile",
    data: JSON.stringify({
      id: "u-1024",
      name: "Ada Lovelace",
      email: "ada@example.com",
      age: 36,
      active: true,
      roles: ["admin", "editor"],
      profile: { website: "https://example.com", bio: "Mathematician & writer." },
    }, null, 2),
    schema: JSON.stringify({
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      required: ["id", "name", "email"],
      additionalProperties: false,
      properties: {
        id: { type: "string", pattern: "^u-[0-9]+$" },
        name: { type: "string", minLength: 2, maxLength: 80 },
        email: { type: "string", format: "email" },
        age: { type: "integer", minimum: 0, maximum: 150 },
        active: { type: "boolean" },
        roles: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", enum: ["admin", "editor", "viewer"] } },
        profile: {
          type: "object",
          properties: {
            website: { type: "string", format: "uri" },
            bio: { type: "string", maxLength: 280 },
          },
        },
      },
    }, null, 2),
  },
  {
    id: "catalog",
    name: "Product catalog",
    data: JSON.stringify({
      products: [
        { sku: "A-100", name: "Keyboard", price: 49.99, inStock: true },
        { sku: "A-101", name: "Mouse", price: 19.5, inStock: false },
      ],
    }, null, 2),
    schema: JSON.stringify({
      type: "object",
      required: ["products"],
      properties: {
        products: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["sku", "name", "price"],
            properties: {
              sku: { type: "string", pattern: "^[A-Z]-\\d{3}$" },
              name: { type: "string", minLength: 1 },
              price: { type: "number", exclusiveMinimum: 0, multipleOf: 0.01 },
              inStock: { type: "boolean" },
            },
          },
        },
      },
    }, null, 2),
  },
  {
    id: "order",
    name: "Order with $ref",
    data: JSON.stringify({
      orderId: "ORD-0001",
      total: { amount: 129.99, currency: "USD" },
      items: [
        { sku: "A-100", qty: 2 },
        { sku: "A-101", qty: 1 },
      ],
    }, null, 2),
    schema: JSON.stringify({
      $schema: "http://json-schema.org/draft-07/schema#",
      definitions: {
        money: {
          type: "object",
          required: ["amount", "currency"],
          additionalProperties: false,
          properties: {
            amount: { type: "number", minimum: 0 },
            currency: { type: "string", enum: ["USD", "EUR", "INR", "GBP"] },
          },
        },
        lineItem: {
          type: "object",
          required: ["sku", "qty"],
          properties: {
            sku: { type: "string", pattern: "^[A-Z]-\\d{3}$" },
            qty: { type: "integer", minimum: 1 },
          },
        },
      },
      type: "object",
      required: ["orderId", "total", "items"],
      properties: {
        orderId: { type: "string", pattern: "^ORD-\\d{4}$" },
        total: { $ref: "#/definitions/money" },
        items: { type: "array", minItems: 1, items: { $ref: "#/definitions/lineItem" } },
      },
    }, null, 2),
  },
];

/* ---------- Main component ---------- */

type StatusKind = "idle" | "success" | "error";

interface StatusState {
  kind: StatusKind;
  message: string;
}

export default function JsonValidator() {
  const [dataText, setDataText] = useState("");
  const [schemaText, setSchemaText] = useState("");

  const [issues, setIssues] = useState<Issue[]>([]);
  const [warnings, setWarnings] = useState<Issue[]>([]);
  const [status, setStatus] = useState<StatusState>({ kind: "idle", message: "" });
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [dataStats, setDataStats] = useState<Stats | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  /* live stats (debounced) */
  useEffect(() => {
    const handle = window.setTimeout(() => {
      if (!dataText.trim()) { setDataStats(null); return; }
      try {
        const parsed = JSON.parse(dataText);
        const s = computeStats(parsed);
        s.bytes = new TextEncoder().encode(dataText).length;
        setDataStats(s);
      } catch { setDataStats(null); }
    }, 300);
    return () => window.clearTimeout(handle);
  }, [dataText]);

  /* global keyboard shortcut: Ctrl/Cmd + Enter */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        runValidation();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataText, schemaText]);

  const runValidation = useCallback(() => {
    setIssues([]);
    setWarnings([]);
    setElapsed(null);

    if (!dataText.trim()) {
      setStatus({ kind: "error", message: "Please enter JSON data to validate." });
      return;
    }

    let data: unknown;
    try {
      data = JSON.parse(dataText);
    } catch (e) {
      setStatus({ kind: "error", message: `Invalid JSON: ${parseErrorMessage(e, dataText)}` });
      return;
    }

    let schema: unknown = undefined;
    if (schemaText.trim()) {
      try {
        schema = JSON.parse(schemaText);
      } catch (e) {
        setStatus({ kind: "error", message: `Invalid schema JSON: ${parseErrorMessage(e, schemaText)}` });
        return;
      }
      if (schema !== true && schema !== false && (!schema || typeof schema !== "object" || Array.isArray(schema))) {
        setStatus({ kind: "error", message: "Schema must be a JSON object or a boolean." });
        return;
      }
    }

    const start = performance.now();
    const ctx: Ctx = { root: schema, errors: [], warnings: [] };

    if (schema !== undefined) {
      validate(data, schema, ctx, "$", new Set());
      collectWarnings(schema, ctx);
    }

    setElapsed(performance.now() - start);
    setIssues(ctx.errors);
    setWarnings(ctx.warnings);

    if (schema === undefined) {
      setStatus({ kind: "success", message: "Valid JSON syntax. No schema supplied — syntax only." });
    } else if (ctx.errors.length === 0) {
      setStatus({ kind: "success", message: "Valid JSON — matches every enforced schema constraint." });
    } else {
      setStatus({ kind: "error", message: `${ctx.errors.length} validation error${ctx.errors.length === 1 ? "" : "s"} found.` });
    }
  }, [dataText, schemaText]);

  const formatData = () => {
    try {
      const parsed = JSON.parse(dataText);
      setDataText(JSON.stringify(parsed, null, 2));
      setStatus({ kind: "idle", message: "JSON formatted." });
    } catch (e) {
      setStatus({ kind: "error", message: `Cannot format: ${parseErrorMessage(e, dataText)}` });
    }
  };

  const minifyData = () => {
    try {
      const parsed = JSON.parse(dataText);
      setDataText(JSON.stringify(parsed));
      setStatus({ kind: "idle", message: "JSON minified." });
    } catch (e) {
      setStatus({ kind: "error", message: `Cannot minify: ${parseErrorMessage(e, dataText)}` });
    }
  };

  const sortKeys = () => {
    try {
      const parsed = JSON.parse(dataText);
      setDataText(JSON.stringify(sortKeysDeep(parsed), null, 2));
      setStatus({ kind: "idle", message: "Object keys sorted recursively." });
    } catch (e) {
      setStatus({ kind: "error", message: `Cannot sort keys: ${parseErrorMessage(e, dataText)}` });
    }
  };

  const pasteData = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setDataText(text);
      setStatus({ kind: "idle", message: "Pasted from clipboard." });
    } catch {
      setStatus({ kind: "error", message: "Clipboard read is unavailable in this browser." });
    }
  };

  const clearData = () => {
    setDataText("");
    setDataStats(null);
    setStatus({ kind: "idle", message: "JSON data cleared." });
  };

  const generateSchema = () => {
    try {
      const parsed = JSON.parse(dataText);
      const generated = inferSchema(parsed);
      setSchemaText(JSON.stringify(generated, null, 2));
      setStatus({ kind: "idle", message: "Schema generated from your JSON — review it, then validate." });
    } catch (e) {
      setStatus({ kind: "error", message: `Cannot generate schema: ${parseErrorMessage(e, dataText)}` });
    }
  };

  const loadSample = (id: string) => {
    const sample = SAMPLES.find((s) => s.id === id);
    if (!sample) return;
    setDataText(sample.data);
    setSchemaText(sample.schema);
    setIssues([]);
    setWarnings([]);
    setStatus({ kind: "idle", message: `Loaded sample: ${sample.name}.` });
  };

  const resultText = useMemo(() => {
    const lines: string[] = [];
    lines.push(status.message || "No result yet.");
    if (issues.length) {
      lines.push("");
      lines.push("Validation errors:");
      for (const issue of issues) lines.push(`• ${issue.path}  [${issue.keyword}]  ${issue.message}`);
    }
    if (warnings.length) {
      lines.push("");
      lines.push("Schema warnings (not enforced):");
      for (const w of warnings) lines.push(`• ${w.path}  [${w.keyword}]  ${w.message}`);
    }
    if (elapsed !== null) {
      lines.push("");
      lines.push(`Completed in ${elapsed.toFixed(2)} ms.`);
    }
    return lines.join("\n");
  }, [status, issues, warnings, elapsed]);

  const copyResult = async () => {
    try {
      await navigator.clipboard.writeText(resultText);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1500);
    } catch {
      setCopyState("error");
      window.setTimeout(() => setCopyState("idle"), 2000);
    }
  };

  const downloadResult = () => {
    const url = URL.createObjectURL(new Blob([resultText], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "json-validation-result.txt";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const resetAll = () => {
    setDataText("");
    setSchemaText("");
    setIssues([]);
    setWarnings([]);
    setStatus({ kind: "idle", message: "" });
    setElapsed(null);
    setDataStats(null);
    setCopyState("idle");
  };

  const statsLabel = dataStats
    ? `${dataStats.keys} key${dataStats.keys === 1 ? "" : "s"} · depth ${dataStats.depth} · ${formatBytes(dataStats.bytes)}`
    : "Waiting for valid JSON…";

  return (
    <ToolShell title="JSON Validator" wide onReset={resetAll}>
      <style>{STYLES}</style>

      <div className="jv-root">
        <header className="jv-hero">
          <div className="jv-hero-text">
            <span className="jv-eyebrow">JSON VALIDATOR · PRO</span>
            <h2>Validate JSON and JSON Schema — instantly, privately, entirely in your browser.</h2>
            <p>Full draft-07 style validation: types, formats, $ref, allOf/anyOf/oneOf, patternProperties, dependencies, and more. Nothing leaves your device.</p>
          </div>
          <div className="jv-badges">
            <span className="jv-badge">Runs 100% locally</span>
            <span className="jv-badge">No uploads</span>
            <span className="jv-badge">Draft-07 subset</span>
          </div>
        </header>

        <div className="jv-toolbar">
          <button type="button" className="jv-btn jv-btn-primary" onClick={runValidation}>
            Validate <kbd className="jv-kbd">Ctrl ↵</kbd>
          </button>
          <button type="button" className="jv-btn" onClick={formatData}>Format JSON</button>
          <button type="button" className="jv-btn" onClick={minifyData}>Minify</button>
          <button type="button" className="jv-btn" onClick={sortKeys}>Sort keys</button>
          <select
            className="jv-select"
            defaultValue=""
            onChange={(e) => {
              const value = e.target.value;
              if (value) loadSample(value);
              e.currentTarget.value = "";
            }}
            aria-label="Load a sample"
          >
            <option value="">Load sample…</option>
            {SAMPLES.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <button type="button" className="jv-btn jv-btn-ghost" onClick={resetAll}>Clear all</button>
        </div>

        <div className="jv-grid">
          <section className="jv-card">
            <div className="jv-card-head">
              <div>
                <h3>JSON data</h3>
                <span className="jv-stat">{statsLabel}</span>
              </div>
              <div className="jv-card-actions">
                <button type="button" className="jv-mini-btn" onClick={() => void pasteData()}>Paste</button>
                <button type="button" className="jv-mini-btn" onClick={clearData}>Clear</button>
              </div>
            </div>
            <textarea
              className="jv-textarea"
              rows={12}
              spellCheck={false}
              value={dataText}
              onChange={(e) => setDataText(e.target.value)}
              placeholder={'{\n  "id": "u-1024",\n  "name": "Ada Lovelace",\n  "email": "ada@example.com"\n}'}
            />
          </section>

          <section className="jv-card">
            <div className="jv-card-head">
              <div>
                <h3>JSON Schema</h3>
                <span className="jv-stat">Optional — leave blank for syntax-only checks</span>
              </div>
              <div className="jv-card-actions">
                <button type="button" className="jv-mini-btn" onClick={generateSchema}>Generate from data</button>
                <button type="button" className="jv-mini-btn" onClick={() => setSchemaText("")}>Clear</button>
              </div>
            </div>
            <textarea
              className="jv-textarea"
              rows={12}
              spellCheck={false}
              value={schemaText}
              onChange={(e) => setSchemaText(e.target.value)}
              placeholder={'{\n  "type": "object",\n  "required": ["id"],\n  "properties": {\n    "id": { "type": "string" }\n  }\n}'}
            />
          </section>
        </div>

        <section className="jv-card jv-result">
          <div className="jv-card-head">
            <h3>Validation result</h3>
            <div className="jv-card-actions">
              <button type="button" className="jv-mini-btn" onClick={() => void copyResult()} disabled={!resultText}>
                {copyState === "copied" ? "Copied!" : copyState === "error" ? "Copy failed" : "Copy result"}
              </button>
              <button type="button" className="jv-mini-btn" onClick={downloadResult} disabled={!resultText}>Download</button>
            </div>
          </div>

          <div className={`jv-status is-${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
            <span className="dot" aria-hidden="true" />
            <span>{status.message || "Ready. Paste JSON and press Validate — or use Ctrl/Cmd + Enter."}</span>
            {elapsed !== null && <span className="jv-elapsed">{elapsed.toFixed(2)} ms</span>}
          </div>

          {issues.length > 0 && (
            <div className="jv-issue-block">
              <div className="jv-section-label">Errors <span className="jv-pill is-err">{issues.length}</span></div>
              <ul className="jv-issues">
                {issues.map((issue, i) => (
                  <li key={`err-${i}`} className="jv-issue is-err">
                    <code className="path">{issue.path}</code>
                    <span className="kw">{issue.keyword}</span>
                    <span className="msg">{issue.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="jv-issue-block">
              <div className="jv-section-label">Schema warnings <span className="jv-pill is-warn">{warnings.length}</span></div>
              <ul className="jv-issues">
                {warnings.map((w, i) => (
                  <li key={`warn-${i}`} className="jv-issue is-warn">
                    <code className="path">{w.path}</code>
                    <span className="kw">{w.keyword}</span>
                    <span className="msg">{w.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!issues.length && !warnings.length && status.kind === "success" && (
            <div className="jv-empty-ok">No issues reported. Everything looks good.</div>
          )}
        </section>

        <p className="jv-footnote">
          All checks run locally in your browser. The validator covers the draft-07 vocabulary plus selected 2019-09 keywords;
          external <code>$ref</code> URLs are reported rather than fetched, and <code>format</code> checks are pragmatic rather than RFC-exhaustive.
        </p>
      </div>
    </ToolShell>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

/* ============================================================================
 * Scoped styles (premium UI, theme: #ff5a1f → #e64a14)
 * ========================================================================== */

const STYLES = `
.jv-root {
  --jv-1: #ff5a1f;
  --jv-2: #e64a14;
  --jv-grad: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
  --jv-ink: #0b1220;
  --jv-muted: #64748b;
  --jv-line: #e6e9f0;
  --jv-surface: #ffffff;
  --jv-surface-2: #f8fafc;
  --jv-err: #dc2626;
  --jv-ok: #059669;
  --jv-warn: #d97706;
  color: var(--jv-ink);
  display: flex;
  flex-direction: column;
  gap: 16px;
  font-size: 14px;
}

/* Hero */
.jv-hero {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 20px 22px;
  border-radius: 16px;
  background: linear-gradient(135deg, rgba(255, 90, 31, 0.10), rgba(230, 74, 20, 0.02));
  border: 1px solid rgba(255, 90, 31, 0.20);
}
.jv-hero-text { max-width: 640px; }
.jv-eyebrow {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--jv-grad);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  box-shadow: 0 6px 14px -8px rgba(255, 90, 31, 0.75);
}
.jv-hero h2 { margin: 10px 0 6px; font-size: 20px; line-height: 1.3; letter-spacing: -0.01em; }
.jv-hero p { margin: 0; color: var(--jv-muted); font-size: 14px; line-height: 1.55; }
.jv-badges { display: flex; flex-wrap: wrap; gap: 8px; }
.jv-badge {
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: #fff;
  border: 1px solid var(--jv-line);
  color: var(--jv-muted);
}

/* Toolbar */
.jv-toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.jv-btn {
  appearance: none;
  border: 1px solid var(--jv-line);
  background: #fff;
  color: var(--jv-ink);
  padding: 9px 14px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.jv-btn:hover { border-color: var(--jv-1); color: var(--jv-2); transform: translateY(-1px); }
.jv-btn:active { transform: translateY(0); }
.jv-btn:disabled { opacity: 0.45; cursor: not-allowed; transform: none; }
.jv-btn-primary {
  background: var(--jv-grad);
  border-color: transparent;
  color: #fff;
  box-shadow: 0 10px 20px -10px rgba(255, 90, 31, 0.75);
}
.jv-btn-primary:hover { color: #fff; filter: brightness(1.06); }
.jv-btn-ghost { background: transparent; }
.jv-kbd {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.22);
  border: 1px solid rgba(255, 255, 255, 0.28);
}
.jv-select {
  appearance: none;
  border: 1px solid var(--jv-line);
  background: #fff url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'><polyline points='6 9 12 15 18 9'/></svg>") no-repeat right 10px center;
  color: var(--jv-ink);
  padding: 9px 32px 9px 14px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease;
}
.jv-select:hover { border-color: var(--jv-1); }

/* Cards */
.jv-card {
  background: var(--jv-surface);
  border: 1px solid var(--jv-line);
  border-radius: 16px;
  padding: 16px 18px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 24px -20px rgba(15, 23, 42, 0.25);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.jv-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.jv-card-head h3 { margin: 0; font-size: 14px; font-weight: 700; letter-spacing: 0.01em; }
.jv-card-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.jv-mini-btn {
  appearance: none;
  border: 1px solid var(--jv-line);
  background: #fff;
  color: var(--jv-muted);
  padding: 5px 10px;
  border-radius: 8px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
}
.jv-mini-btn:hover { color: var(--jv-2); border-color: var(--jv-1); background: #fff7f3; }
.jv-mini-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.jv-stat { display: block; margin-top: 4px; font-size: 11.5px; color: var(--jv-muted); }

/* Textareas */
.jv-textarea {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  min-height: 240px;
  border-radius: 12px;
  border: 1px solid var(--jv-line);
  background: var(--jv-surface-2);
  padding: 12px 14px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--jv-ink);
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}
.jv-textarea:focus {
  border-color: var(--jv-1);
  background: #fff;
  box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.16);
}
.jv-textarea::placeholder { color: #94a3b8; }

/* Grid */
.jv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 900px) { .jv-grid { grid-template-columns: 1fr; } }

/* Status */
.jv-status {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--jv-line);
  background: var(--jv-surface-2);
  color: var(--jv-ink);
}
.jv-status .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; flex: 0 0 auto; }
.jv-status.is-idle { color: var(--jv-muted); font-weight: 500; }
.jv-status.is-success { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
.jv-status.is-error { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
.jv-elapsed {
  margin-left: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  font-weight: 500;
  opacity: 0.7;
}

/* Issues */
.jv-issue-block { display: flex; flex-direction: column; gap: 8px; }
.jv-section-label { font-size: 12px; font-weight: 700; color: var(--jv-muted); text-transform: uppercase; letter-spacing: 0.06em; display: flex; align-items: center; gap: 8px; }
.jv-pill { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
.jv-pill.is-err { background: #fee2e2; color: #991b1b; }
.jv-pill.is-warn { background: #fef3c7; color: #92400e; }
.jv-issues { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; max-height: 340px; overflow: auto; }
.jv-issue {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--jv-line);
  font-size: 12.5px;
  line-height: 1.5;
}
.jv-issue.is-err { border-color: #fecaca; background: #fff5f5; }
.jv-issue.is-warn { border-color: #fde68a; background: #fffbeb; }
.jv-issue .path {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 600;
  color: var(--jv-2);
  white-space: nowrap;
  flex: 0 0 auto;
}
.jv-issue .kw {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: #f1f5f9;
  color: var(--jv-muted);
  flex: 0 0 auto;
}
.jv-issue .msg { flex: 1; color: var(--jv-ink); }
.jv-empty-ok { font-size: 13px; color: var(--jv-ok); font-weight: 600; }

/* Footnote */
.jv-footnote {
  margin: 0;
  font-size: 12px;
  color: var(--jv-muted);
  line-height: 1.6;
}
.jv-footnote code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  background: #f1f5f9;
  padding: 1px 5px;
  border-radius: 5px;
}
`;