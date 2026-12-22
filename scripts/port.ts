import { createServer } from "node:net";

/**
 * Whether nobody has this port on any address "localhost" can mean. Several apps can hold one port, each on another
 * address, and a browser then opens whichever answers first. An app is noticed only by asking for its own address,
 * so each is asked for by name.
 */
export async function portFree(port: number): Promise<boolean> {
  for (const host of ["127.0.0.1", "::1", "0.0.0.0", "::"]) {
    const taken = await new Promise<boolean>((done) => {
      const s = createServer();
      // Any other error means that this computer doesn't have the address, for example without IPv6.
      s.once("error", (e: NodeJS.ErrnoException) => done(e.code === "EADDRINUSE" || e.code === "EACCES"));
      s.listen({ port, host, exclusive: true }, () => s.close(() => done(false)));
    });
    if (taken) return false;
  }
  return true;
}
