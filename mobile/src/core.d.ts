// Made by Farbod Yekta.
export type Segment = string | number;
export type JsonType = "null" | "array" | "object" | "string" | "number" | "boolean";
export type TypeLanguage = "typescript" | "go" | "python";
export interface Stats { nodes: number; depth: number; uniqueKeys: number; types: Record<JsonType, number> }
export const TYPE_LANGUAGES: { id: TypeLanguage; label: string; ext: string }[];
export function parse(text: string): { value: unknown; warnings: { kind: string; path: Segment[]; raw?: string }[] };
export function formatText(text: string, indent?: number): string;
export function typeOf(value: unknown): JsonType;
export function stats(value: unknown): Stats;
export function get(value: unknown, path: Segment[]): unknown;
export function pathText(path: Segment[]): string;
export function pointer(path: Segment[]): string;
export function search(value: unknown, query: string): Segment[][];
export function query(value: unknown, expression: string): { value: unknown; path: Segment[] }[];
export function inferSchema(value: unknown, options?: { title?: string; enums?: boolean; closed?: boolean }): object;
export function generateTypes(schema: object, language: TypeLanguage, rootName?: string): string;
