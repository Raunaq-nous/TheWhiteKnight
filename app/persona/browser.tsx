"use client";

import { useState } from "react";

type ExpectedFile = { name: string; desc: string };

export function PersonaBrowser({
  coreFiles,
  resumes,
  expectedFiles,
}: {
  coreFiles: string[];
  resumes: string[];
  expectedFiles: ExpectedFile[];
}) {
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [content, setContent] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const openFileContent = async (name: string) => {
    if (openFile === name) { setOpenFile(null); return; }
    setOpenFile(name);
    setLoading(true);
    setError("");
    setContent("");
    try {
      const res = await fetch(`/api/persona?file=${encodeURIComponent(name)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Read failed: ${res.status}`);
      setContent(data.content || "");
    } catch (e: any) {
      setError(e.message || "Failed to read file.");
    } finally {
      setLoading(false);
    }
  };

  const downloadFile = (name: string) => {
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="cols">
      <section className="panel pad">
        <h2>The files it reads</h2>
        <p style={{ marginTop: 10 }}>These are yours. Nothing here is ever overwritten.</p>
        <ul className="rows" style={{ marginTop: 22 }}>
          {expectedFiles.map(f => {
            const isReady = coreFiles.includes(f.name);
            const isOpen = openFile === f.name;
            return (
              <li key={f.name}>
                <div className="grow stack tight">
                  <div className="line apart start">
                    <div><h3>{f.desc}</h3><small>{f.name}</small></div>
                    {isReady ? <button className="btn small" onClick={() => openFileContent(f.name)} aria-expanded={isOpen}>{isOpen ? "Close" : "Read"}</button> : <span className="tag">Not added yet</span>}
                  </div>
                  {isOpen && loading && <p role="status">Loading...</p>}
                  {isOpen && error && <p className="is-bad" role="alert">{error}</p>}
                  {isOpen && !loading && !error && content && (
                    <>
                      <div className="line"><button className="btn small" onClick={() => navigator.clipboard.writeText(content)}>Copy</button><button className="btn small" onClick={() => downloadFile(f.name)}>Download</button></div>
                      <pre className="paper" tabIndex={0} style={{ maxHeight: 480 }}>{content}</pre>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="fine" style={{ marginTop: 20 }}>You can only read them here. To change them, edit the <code>persona/</code> folder of the repo on your computer, then deploy again.</p>
      </section>
      <section className="panel pad">
        <h2>Old resumes</h2>
        <p style={{ marginTop: 10 }}>{resumes.length} {resumes.length === 1 ? "version" : "versions"}</p>
        {resumes.length === 0 ? <p className="fine">No resumes found</p> : <ul className="rows scroll" style={{ marginTop: 18, maxHeight: 420 }}>{resumes.map(r => <li key={r} style={{ wordBreak: "break-word" }}>{r}</li>)}</ul>}
      </section>
    </div>
  );
}
