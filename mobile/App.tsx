// Made by Farbod Yekta.
import React, { useMemo, useState } from "react";
import { FlatList, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as core from "./src/core";
import type { Segment, TypeLanguage } from "./src/core";
import { usePro } from "./src/pro";
import data from "./data/samples.json";

const TABS = [["source", "Source"], ["tree", "Tree"], ["query", "JSONPath"], ["types", "Types"]] as const;
type Tab = (typeof TABS)[number][0];
interface Row { value: unknown; path: Segment[]; id: string }

const FREE_CHARS = 256 * 1024;
const preview = (v: unknown, limit = 60): string => {
  if (Array.isArray(v)) return "[" + v.length + (v.length === 1 ? " item]" : " items]");
  if (v !== null && typeof v === "object") return "{" + Object.keys(v).length + " keys}";
  const text = JSON.stringify(v);
  return text.length > limit ? text.slice(0, limit) + "…" : text;
};

function visibleRows(root: unknown, open: Set<string>): Row[] {
  const out: Row[] = [];
  const visit = (value: unknown, path: Segment[]) => {
    const id = core.pointer(path);
    out.push({ value, path, id });
    if (value === null || typeof value !== "object" || !open.has(id)) return;
    if (Array.isArray(value)) value.forEach((v, i) => visit(v, [...path, i]));
    else for (const [k, v] of Object.entries(value)) visit(v, [...path, k]);
  };
  visit(root, []);
  return out;
}

export default function App() {
  const pro = usePro();
  const [text, setText] = useState(data.samples[0].text);
  const [tab, setTab] = useState<Tab>("tree");
  const [open, setOpen] = useState(() => new Set(["", "/data", "/data/0"]));
  const [selected, setSelected] = useState<Segment[]>([]);
  const [find, setFind] = useState("");
  const [path, setPath] = useState("$.data[?(@.subtotal > 400)].customer.name");
  const [language, setLanguage] = useState<TypeLanguage>("typescript");

  const doc = useMemo(() => {
    if (text.length > FREE_CHARS && !pro.unlocked) return { error: "This payload is over 256 KB. Unlock Pro to open it." };
    try { const { value } = core.parse(text); return { value, stats: core.stats(value) }; } catch (e) { return { error: (e as Error).message }; }
  }, [text, pro.unlocked]);
  const ready = doc.stats !== undefined;

  const rows = useMemo<Row[]>(() => {
    if (!ready) return [];
    if (find) return core.search(doc.value, find).slice(0, 500).map((p) => ({ path: p, value: core.get(doc.value, p), id: core.pointer(p) }));
    return visibleRows(doc.value, open);
  }, [doc, ready, find, open]);

  const results = useMemo(() => {
    if (!ready || tab !== "query") return { list: [] };
    try { return { list: core.query(doc.value, path) }; } catch (e) { return { list: [], error: (e as Error).message }; }
  }, [doc, ready, tab, path]);

  const press = (row: Row) => {
    setSelected(row.path);
    if (row.value === null || typeof row.value !== "object" || find) return;
    const next = new Set(open);
    if (!next.delete(row.id)) next.add(row.id);
    setOpen(next);
  };
  const go = (next: Tab) => {
    if (next === "query" && !pro.need("JSONPath")) return;
    if (next === "types" && !pro.need("Type generation")) return;
    setTab(next);
  };
  const loadSample = (sample: string) => { setText(sample); setSelected([]); setOpen(new Set([""])); setTab("tree"); };

  return (
    <SafeAreaView style={s.screen}>
      <StatusBar style="light" />
      <View style={s.top}>
        <Text style={s.h1}>JSON Tree Inspector</Text>
        <Pressable accessibilityRole="button" style={s.proButton} onPress={pro.open}><Text style={s.proText}>{pro.unlocked ? "Pro" : "Unlock Pro"}</Text></Pressable>
      </View>
      <View style={s.tabs} accessibilityRole="tablist">
        {TABS.map(([id, label]) => (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} style={[s.tab, tab === id && s.tabOn]} onPress={() => go(id)}>
            <Text style={[s.tabText, tab === id && s.tabTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {doc.error !== undefined && <Text style={s.error}>{doc.error}</Text>}

      {tab === "source" && (
        <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
          <TextInput accessibilityLabel="JSON source" style={[s.input, s.mono, s.source]} multiline value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} spellCheck={false} />
          <View style={s.row}>
            <Pressable accessibilityRole="button" style={s.button} onPress={() => { if (ready) setText(core.formatText(text)); }}><Text style={s.text}>Format</Text></Pressable>
            <Pressable accessibilityRole="button" style={s.button} onPress={() => setText("")}><Text style={s.text}>Clear</Text></Pressable>
          </View>
          <Text style={s.h2}>Samples</Text>
          {data.samples.map((x) => <Pressable key={x.id} accessibilityRole="button" style={s.sample} onPress={() => loadSample(x.text)}><Text style={s.text}>{x.label}</Text><Text style={s.dim}>{x.note}</Text></Pressable>)}
        </ScrollView>
      )}

      {tab === "tree" && ready && (
        <>
          <View style={s.bar}><TextInput accessibilityLabel="Search keys and values" placeholder="Search keys and values" placeholderTextColor="#99a6ac" style={s.input} value={find} onChangeText={setFind} autoCapitalize="none" autoCorrect={false} /></View>
          <FlatList
            style={s.flex}
            data={rows}
            keyExtractor={(r) => r.id || "root"}
            initialNumToRender={30}
            ListEmptyComponent={<Text style={[s.dim, s.pad]}>No matches.</Text>}
            renderItem={({ item }) => {
              const type = core.typeOf(item.value), box = type === "object" || type === "array";
              const name = find ? core.pathText(item.path) : item.path.length ? String(item.path[item.path.length - 1]) : "root";
              return (
                <Pressable accessibilityRole="button" accessibilityState={box ? { expanded: open.has(item.id) } : undefined} onPress={() => press(item)} style={[s.node, { paddingLeft: 12 + (find ? 0 : item.path.length * 16) }, core.pointer(selected) === item.id && s.nodeOn]}>
                  <Text style={[s.mono, s.dim, s.twist]}>{box && !find ? (open.has(item.id) ? "▾" : "▸") : ""}</Text>
                  <Text style={[s.mono, s.flex]} numberOfLines={find ? 2 : 1}>{name}: <Text style={{ color: COLORS[type] }}>{preview(item.value)}</Text></Text>
                </Pressable>
              );
            }}
          />
          <View style={s.detail}>
            <Text selectable style={[s.mono, s.strong]}>{core.pathText(selected)}</Text>
            <Text selectable numberOfLines={3} style={s.mono}>{preview(core.get(doc.value, selected), 400)}</Text>
            <Text style={s.dim}>{doc.stats?.nodes} nodes, depth {doc.stats?.depth}</Text>
          </View>
        </>
      )}

      {tab === "query" && ready && (
        <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
          <TextInput accessibilityLabel="JSONPath expression" style={[s.input, s.mono]} value={path} onChangeText={setPath} autoCapitalize="none" autoCorrect={false} />
          <Text style={[s.h2, results.error !== undefined && s.bad]}>{results.error ?? results.list.length + (results.list.length === 1 ? " result" : " results")}</Text>
          {results.list.slice(0, 200).map((r) => <View key={core.pointer(r.path)} style={s.result}><Text selectable style={[s.mono, s.dim]}>{core.pathText(r.path)}</Text><Text selectable style={[s.mono, { color: COLORS[core.typeOf(r.value)] }]}>{preview(r.value, 300)}</Text></View>)}
        </ScrollView>
      )}

      {tab === "types" && ready && (
        <ScrollView contentContainerStyle={s.pad}>
          <View style={s.row}>{core.TYPE_LANGUAGES.map((l) => <Pressable key={l.id} accessibilityRole="button" accessibilityState={{ selected: l.id === language }} style={[s.button, l.id === language && s.buttonOn]} onPress={() => setLanguage(l.id)}><Text style={s.text}>{l.label}</Text></Pressable>)}</View>
          <ScrollView horizontal><Text selectable style={[s.mono, s.code]}>{core.generateTypes(core.inferSchema(doc.value, { enums: true }), language)}</Text></ScrollView>
        </ScrollView>
      )}
      {pro.sheet}
    </SafeAreaView>
  );
}

const COLORS = { string: "#8fcf9b", number: "#7fb7ee", boolean: "#e59a72", null: "#a7a0c8", object: "#99a6ac", array: "#99a6ac" };
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#111416" },
  flex: { flex: 1 },
  top: { paddingHorizontal: 16, paddingTop: 28, paddingBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  h1: { color: "#e6ebed", fontSize: 20, fontWeight: "700" },
  h2: { color: "#e6ebed", fontSize: 16, fontWeight: "700", marginTop: 18, marginBottom: 8 },
  proButton: { minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: 6, borderWidth: 1, borderColor: "#e8a33d" },
  proText: { color: "#e8a33d", fontWeight: "700", fontSize: 15 },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderColor: "#283034", paddingHorizontal: 8 },
  tab: { minHeight: 46, justifyContent: "center", paddingHorizontal: 12, borderBottomWidth: 2, borderColor: "transparent" },
  tabOn: { borderColor: "#e8a33d" },
  tabText: { color: "#99a6ac", fontSize: 15 },
  tabTextOn: { color: "#e6ebed", fontWeight: "700" },
  error: { color: "#ef7f74", backgroundColor: "#2d1715", padding: 12, fontSize: 15 },
  bad: { color: "#ef7f74" },
  pad: { padding: 16 },
  bar: { padding: 12 },
  text: { color: "#e6ebed", fontSize: 16 },
  dim: { color: "#99a6ac", fontSize: 14 },
  strong: { fontWeight: "700" },
  mono: { color: "#e6ebed", fontFamily: "monospace", fontSize: 13.5 },
  input: { minHeight: 44, borderWidth: 1, borderColor: "#465259", borderRadius: 6, backgroundColor: "#0c0f11", color: "#e6ebed", paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 },
  source: { minHeight: 300, maxHeight: 420, textAlignVertical: "top" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10, marginBottom: 10 },
  button: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 6, borderWidth: 1, borderColor: "#465259", backgroundColor: "#191e21" },
  buttonOn: { borderColor: "#e8a33d" },
  sample: { paddingVertical: 12, borderBottomWidth: 1, borderColor: "#283034", gap: 2 },
  node: { minHeight: 44, flexDirection: "row", alignItems: "center", paddingRight: 12, borderBottomWidth: 1, borderColor: "#1d2326" },
  nodeOn: { backgroundColor: "#2b2414" },
  twist: { width: 20 },
  detail: { padding: 14, gap: 4, borderTopWidth: 1, borderColor: "#465259", backgroundColor: "#191e21" },
  result: { paddingVertical: 9, borderBottomWidth: 1, borderColor: "#283034", gap: 2 },
  code: { lineHeight: 20 },
});
