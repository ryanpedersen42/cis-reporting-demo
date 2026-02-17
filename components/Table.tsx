export function Table<T extends Record<string, any>>(props: {
    rows: T[];
    columns: Array<{ key: keyof T; header: string; render?: (row: T) => React.ReactNode }>;
    onRowClick?: (row: T) => void;
  }) {
    const { rows, columns } = props;
    return (
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={String(c.key)} style={{ textAlign: "left", fontSize: 12, color: "#666", padding: "10px 8px", borderBottom: "1px solid #eee" }}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => (
              <tr
                key={idx}
                onClick={() => props.onRowClick?.(r)}
                style={{ cursor: props.onRowClick ? "pointer" : "default" }}
              >
                {columns.map((c) => (
                  <td key={String(c.key)} style={{ padding: "10px 8px", borderBottom: "1px solid #f2f2f2", verticalAlign: "top" }}>
                    {c.render ? c.render(r) : String(r[c.key] ?? "")}
                  </td>
                ))}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={columns.length} style={{ padding: 12, color: "#777" }}>
                  No rows.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }