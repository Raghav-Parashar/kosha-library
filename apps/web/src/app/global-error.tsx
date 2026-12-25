"use client";

/** The last resort, when the root layout itself fails: no styles or fonts can be relied on. */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeContent: "center",
          padding: 24,
          background: "#3A2A1C",
          color: "#F3EBDD",
          font: "17px/1.5 Georgia, serif",
        }}
      >
        <title>Kosha Library</title>
        <h1>The library didn’t open</h1>
        <p>Something went wrong on our side. Please try again.</p>
        <button
          type="button"
          onClick={() => retry()}
          style={{ minHeight: 44, font: "inherit", justifySelf: "start" }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
