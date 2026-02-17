export function Card(props: { title?: string; children: React.ReactNode; right?: React.ReactNode }) {
    return (
      <div style={{ background: "#fff", border: "1px solid #e6e6e6", borderRadius: 12, padding: 16, marginBottom: 12 }}>
        {(props.title || props.right) && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
            {props.title ? <h2 style={{ margin: 0, fontSize: 16 }}>{props.title}</h2> : <div />}
            {props.right ?? null}
          </div>
        )}
        <div style={{ marginTop: props.title || props.right ? 12 : 0 }}>{props.children}</div>
      </div>
    );
  }