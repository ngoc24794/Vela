import * as React from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting
} from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { yaml } from "@codemirror/lang-yaml";
import { json } from "@codemirror/lang-json";
import { oneDark } from "@codemirror/theme-one-dark";
import { tags } from "@lezer/highlight";
import { useAppStore } from "@/store/useAppStore";
import { cn } from "@/lib/cn";

const lightHighlightStyle = HighlightStyle.define([
  { tag: [tags.propertyName, tags.attributeName], color: "#0369a1", fontWeight: "600" },
  { tag: [tags.string, tags.special(tags.string)], color: "#047857" },
  { tag: [tags.number, tags.integer, tags.float], color: "#b45309" },
  { tag: [tags.bool, tags.null, tags.atom, tags.keyword], color: "#4f46e5", fontWeight: "600" },
  { tag: [tags.comment, tags.lineComment], color: "#64748b", fontStyle: "italic" },
  { tag: [tags.punctuation, tags.separator], color: "#475569" }
]);

const lightEditorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      fontSize: "12.5px",
      fontFamily: "var(--mono)",
      backgroundColor: "#f8fafc",
      color: "#0f172a"
    },
    ".cm-scroller": { overflow: "auto", fontFamily: "var(--mono)" },
    ".cm-gutters": {
      backgroundColor: "#f1f5f9",
      color: "#64748b",
      borderRight: "1px solid #e2e8f0"
    },
    ".cm-activeLine": { backgroundColor: "rgba(3, 105, 161, 0.07)" },
    ".cm-activeLineGutter": { backgroundColor: "rgba(3, 105, 161, 0.12)", color: "#0369a1" },
    ".cm-selectionBackground, ::selection": { backgroundColor: "rgba(3, 105, 161, 0.18)" },
    ".cm-panels": { backgroundColor: "#f1f5f9", color: "#0f172a", borderBottom: "1px solid #cbd5e1" }
  },
  { dark: false }
);

const darkEditorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      fontSize: "12.5px",
      fontFamily: "var(--mono)",
      backgroundColor: "#060b16"
    },
    ".cm-scroller": { overflow: "auto", fontFamily: "var(--mono)" },
    ".cm-gutters": {
      backgroundColor: "#0a1020",
      borderRight: "1px solid rgba(148, 163, 184, 0.14)"
    },
    ".cm-activeLine": { backgroundColor: "rgba(34, 211, 238, 0.06)" },
    ".cm-activeLineGutter": { backgroundColor: "rgba(34, 211, 238, 0.12)", color: "#22d3ee" },
    ".cm-panels": { backgroundColor: "#0f172a", color: "#e2e8f0", borderBottom: "1px solid rgba(148, 163, 184, 0.25)" }
  },
  { dark: true }
);

export interface CodeEditorProps {
  value: string;
  language?: "yaml" | "json" | "text";
  readOnly?: boolean;
  onChange?: (val: string) => void;
}

export function CodeEditor({ value, language = "yaml", readOnly = false, onChange }: CodeEditorProps) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const viewRef = React.useRef<EditorView | null>(null);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const theme = useAppStore((s) => s.theme);

  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const langExt = language === "json" ? [json()] : language === "yaml" ? [yaml()] : [];
    const themeExt =
      theme === "light"
        ? [lightEditorTheme, syntaxHighlighting(lightHighlightStyle)]
        : [oneDark, darkEditorTheme];

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        indentOnInput(),
        bracketMatching(),
        highlightSelectionMatches(),
        search({ top: true }),
        keymap.of([...foldKeymap, ...searchKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        ...langExt,
        ...themeExt,
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && onChangeRef.current) {
            onChangeRef.current(u.state.doc.toString());
          }
        })
      ]
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [language, readOnly, theme]);

  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    }
  }, [value]);

  return (
    <div
      ref={hostRef}
      data-testid="cm6-editor"
      className={cn("flex-1 min-h-0 overflow-hidden", theme === "light" ? "bg-[#f8fafc]" : "bg-[#060b16]")}
    />
  );
}
