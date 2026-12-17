// Just enough of the Deno runtime for tsc to follow a test's import into the
// edge functions' shared files (config.ts, pdf.ts, shop-logo.ts) under
// tsconfig.test.json. `deno check` (make check-edge) is what checks those
// files against the real Deno types; this only keeps the test typecheck from
// stopping at the names it cannot see.

declare namespace Deno {
  const env: { get(name: string): string | undefined }
  function readFile(path: string | URL): Promise<Uint8Array>
}

declare module 'npm:jspdf@4.2.1' {
  export * from 'jspdf'
}
