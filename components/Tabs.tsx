export function Tabs(props: {
    tabs: Array<{ id: string; label: string; content: React.ReactNode }>;
    activeId: string;
    onChange: (id: string) => void;
  }) {
    return (
      <div>
        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          {props.tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => props.onChange(t.id)}
              style={{
                borderRadius: 999,
                padding: "8px 12px",
                border: "1px solid #e6e6e6",
                background: props.activeId === t.id ? "#111" : "#fff",
                color: props.activeId === t.id ? "#fff" : "#111",
                cursor: "pointer"
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div>{props.tabs.find((t) => t.id === props.activeId)?.content}</div>
      </div>
    );
  }