import "./globals.css";

export const metadata = {
  title: "Drata CIS Requirement Scoring",
  description: "Requirement-first scoring & reporting"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ padding: 24, background: "#fafafa" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto" }}>
          <header style={{ marginBottom: 16 }}>
            <h1 style={{ margin: 0 }}>Drata CIS Requirement Scoring</h1>
            <p style={{ margin: "6px 0 0", color: "#555" }}>
              Requirement-first scoring with global weights, monitor PASS ⇒ Automated/Reported (unless N/A).
            </p>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}