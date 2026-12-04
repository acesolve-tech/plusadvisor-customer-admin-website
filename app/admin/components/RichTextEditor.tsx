"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import { TableKit } from "@tiptap/extension-table";
import { uploadImage } from "../lib/storage";

type Props = {
  value: string;
  onChange: (html: string) => void;
};

function countStats(html: string) {
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const characters = text.length;
  const words = text ? text.split(" ").length : 0;
  const readMinutes = Math.max(1, Math.round(words / 200));
  return { characters, words, readMinutes };
}

export default function RichTextEditor({ value, onChange }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline,
      Link.configure({ openOnClick: false, autolink: true }),
      Image.configure({
        resize: {
          enabled: true,
          directions: ["top-left", "top-right", "bottom-left", "bottom-right"],
          minWidth: 80,
          minHeight: 40,
          alwaysPreserveAspectRatio: true,
        },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TextStyle,
      Color,
      TableKit.configure({ table: { resizable: false } }),
    ],
    content: value,
    immediatelyRender: false,
    // Re-render on cursor moves so toolbar state (active buttons, table
    // controls) follows the selection.
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: "tiptap min-h-[320px] px-4 py-3 focus:outline-none text-sm",
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  });

  useEffect(() => {
    if (!editor) return;
    if (value !== editor.getHTML()) {
      editor.commands.setContent(value || "", { emitUpdate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const stats = useMemo(() => countStats(value), [value]);

  const importRawHtml = useCallback(() => {
    const html = window.prompt("Paste raw HTML to import:", "");
    if (html == null) return;
    editor?.commands.setContent(html, { emitUpdate: true });
  }, [editor]);

  if (!editor) {
    return (
      <div className="rounded-md border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-500">
        Loading editor…
      </div>
    );
  }

  return (
    <div className="rounded-md border border-neutral-200 bg-white">
      <Toolbar editor={editor} onImportHtml={importRawHtml} />
      <div className="max-h-[540px] overflow-y-auto">
        <EditorContent editor={editor} />
      </div>
      <div className="flex items-center justify-between border-t border-neutral-200 px-3 py-2 text-xs text-neutral-500">
        <div>
          {stats.characters.toLocaleString()} characters ·{" "}
          {stats.words.toLocaleString()} words · ~{stats.readMinutes} min read
        </div>
      </div>
    </div>
  );
}

function ImageUploadButton({ editor }: { editor: Editor }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file, "journal/inline");
      editor.chain().focus().setImage({ src: url }).run();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
        title="Upload an image from your computer"
        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
      >
        {uploading ? "Uploading…" : "Upload image"}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFile}
      />
    </>
  );
}

function Toolbar({
  editor,
  onImportHtml,
}: {
  editor: Editor;
  onImportHtml: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-neutral-200 px-2 py-2">
      <Select
        value={
          editor.isActive("heading", { level: 1 })
            ? "h1"
            : editor.isActive("heading", { level: 2 })
              ? "h2"
              : editor.isActive("heading", { level: 3 })
                ? "h3"
                : "p"
        }
        onChange={(v) => {
          if (v === "p") editor.chain().focus().setParagraph().run();
          else
            editor
              .chain()
              .focus()
              .toggleHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 })
              .run();
        }}
        options={[
          { value: "p", label: "P" },
          { value: "h1", label: "H1" },
          { value: "h2", label: "H2" },
          { value: "h3", label: "H3" },
        ]}
      />
      <Divider />
      <TBtn
        active={editor.isActive("bold")}
        onClick={() => editor.chain().focus().toggleBold().run()}
        label="B"
        title="Bold"
        className="font-bold"
      />
      <TBtn
        active={editor.isActive("italic")}
        onClick={() => editor.chain().focus().toggleItalic().run()}
        label="I"
        title="Italic"
        className="italic"
      />
      <TBtn
        active={editor.isActive("underline")}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
        label="U"
        title="Underline"
        className="underline"
      />
      <TBtn
        active={editor.isActive("strike")}
        onClick={() => editor.chain().focus().toggleStrike().run()}
        label="S"
        title="Strikethrough"
        className="line-through"
      />
      <TBtn
        active={editor.isActive("code")}
        onClick={() => editor.chain().focus().toggleCode().run()}
        label="</>"
        title="Inline code"
      />
      <ColorPicker editor={editor} />
      <Divider />
      <TBtn
        active={editor.isActive({ textAlign: "left" })}
        onClick={() => editor.chain().focus().setTextAlign("left").run()}
        label="⇤"
        title="Align left"
      />
      <TBtn
        active={editor.isActive({ textAlign: "center" })}
        onClick={() => editor.chain().focus().setTextAlign("center").run()}
        label="↔"
        title="Align center"
      />
      <TBtn
        active={editor.isActive({ textAlign: "right" })}
        onClick={() => editor.chain().focus().setTextAlign("right").run()}
        label="⇥"
        title="Align right"
      />
      <Divider />
      <TBtn
        active={editor.isActive("bulletList")}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        label="•"
        title="Bullet list"
      />
      <TBtn
        active={editor.isActive("orderedList")}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        label="1."
        title="Ordered list"
      />
      <TBtn
        active={editor.isActive("blockquote")}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
        label="❝"
        title="Blockquote"
      />
      <TBtn
        active={editor.isActive("codeBlock")}
        onClick={() => editor.chain().focus().toggleCodeBlock().run()}
        label="{ }"
        title="Code block"
      />
      <Divider />
      <TBtn
        onClick={() => {
          const url = window.prompt("URL:", "https://");
          if (url == null) return;
          if (url === "") {
            editor.chain().focus().unsetLink().run();
            return;
          }
          editor.chain().focus().setLink({ href: url }).run();
        }}
        active={editor.isActive("link")}
        label="🔗"
        title="Insert link"
      />
      <TBtn
        onClick={() => editor.chain().focus().setHorizontalRule().run()}
        label="―"
        title="Horizontal rule"
      />
      <Divider />
      <ImageUploadButton editor={editor} />
      <button
        type="button"
        onClick={() => {
          const src = window.prompt("Image URL:", "https://");
          if (!src || src === "https://") return;
          editor.chain().focus().setImage({ src }).run();
        }}
        title="Insert an image from a web address"
        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
      >
        Image URL
      </button>
      <button
        type="button"
        onClick={() =>
          editor
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run()
        }
        title="Insert a 3×3 table with a header row"
        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
      >
        Insert table
      </button>
      <div className="ml-auto">
        <button
          type="button"
          onClick={onImportHtml}
          className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
        >
          Import from Raw HTML
        </button>
      </div>
      {editor.isActive("image") && <ImageControls editor={editor} />}
      {editor.isActive("table") && <TableControls editor={editor} />}
    </div>
  );
}

const IMAGE_SIZES: { label: string; width: number | null }[] = [
  { label: "Small", width: 240 },
  { label: "Medium", width: 420 },
  { label: "Large", width: 640 },
  { label: "Full width", width: null },
];

function ImageControls({ editor }: { editor: Editor }) {
  // The resizable node view only reads width/height when it's created, so a
  // preset re-inserts the image (same src/alt/title) instead of just updating
  // attributes. Height is cleared so the browser keeps the aspect ratio.
  const setWidth = (width: number | null) => {
    const attrs = editor.getAttributes("image");
    editor
      .chain()
      .focus()
      .deleteSelection()
      .insertContent({ type: "image", attrs: { ...attrs, width, height: null } })
      .run();
  };
  return (
    <div className="flex w-full flex-wrap items-center gap-1 border-t border-neutral-100 pt-2">
      <span className="mr-1 text-xs font-medium text-neutral-500">
        Image size:
      </span>
      {IMAGE_SIZES.map((s) => (
        <button
          key={s.label}
          type="button"
          onClick={() => setWidth(s.width)}
          className="rounded-md border border-neutral-200 px-2 py-0.5 text-xs text-neutral-700 hover:bg-neutral-50"
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

function TableControls({ editor }: { editor: Editor }) {
  const actions: { label: string; title: string; run: () => boolean; danger?: boolean }[] = [
    { label: "+ Row above", title: "Add row above", run: () => editor.chain().focus().addRowBefore().run() },
    { label: "+ Row below", title: "Add row below", run: () => editor.chain().focus().addRowAfter().run() },
    { label: "− Row", title: "Delete this row", run: () => editor.chain().focus().deleteRow().run() },
    { label: "+ Column left", title: "Add column left", run: () => editor.chain().focus().addColumnBefore().run() },
    { label: "+ Column right", title: "Add column right", run: () => editor.chain().focus().addColumnAfter().run() },
    { label: "− Column", title: "Delete this column", run: () => editor.chain().focus().deleteColumn().run() },
    { label: "Header row", title: "Toggle header row", run: () => editor.chain().focus().toggleHeaderRow().run() },
    { label: "Merge / split", title: "Merge selected cells, or split a merged cell", run: () => editor.chain().focus().mergeOrSplit().run() },
    { label: "Delete table", title: "Delete the whole table", run: () => editor.chain().focus().deleteTable().run(), danger: true },
  ];
  return (
    <div className="flex w-full flex-wrap items-center gap-1 border-t border-neutral-100 pt-2">
      <span className="mr-1 text-xs font-medium text-neutral-500">Table:</span>
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          title={a.title}
          onClick={a.run}
          className={`rounded-md border px-2 py-0.5 text-xs ${
            a.danger
              ? "border-red-200 text-red-600 hover:bg-red-50"
              : "border-neutral-200 text-neutral-700 hover:bg-neutral-50"
          }`}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

function TBtn({
  onClick,
  active,
  label,
  title,
  className,
}: {
  onClick: () => void;
  active?: boolean;
  label: string;
  title: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`rounded px-2 py-1 text-sm transition-colors ${
        active
          ? "bg-neutral-900 text-white"
          : "text-neutral-700 hover:bg-neutral-100"
      } ${className ?? ""}`}
    >
      {label}
    </button>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-neutral-200" />;
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded border border-neutral-200 bg-white px-1.5 py-1 text-xs text-neutral-700"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function ColorPicker({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const colors = [
    "#111827",
    "#dc2626",
    "#ea580c",
    "#ca8a04",
    "#16a34a",
    "#0891b2",
    "#2563eb",
    "#7c3aed",
    "#db2777",
  ];
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Text color"
        className="rounded px-2 py-1 text-sm text-neutral-700 hover:bg-neutral-100"
      >
        A
      </button>
      {open && (
        <div
          role="dialog"
          className="absolute left-0 top-full z-10 mt-1 flex gap-1 rounded-md border border-neutral-200 bg-white p-2 shadow-lg"
        >
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                editor.chain().focus().setColor(c).run();
                setOpen(false);
              }}
              className="h-5 w-5 rounded-full border border-neutral-300"
              style={{ backgroundColor: c }}
              title={c}
            />
          ))}
          <button
            type="button"
            onClick={() => {
              editor.chain().focus().unsetColor().run();
              setOpen(false);
            }}
            className="h-5 w-5 rounded-full border border-neutral-300 bg-white text-[10px] text-neutral-500"
            title="Clear color"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
