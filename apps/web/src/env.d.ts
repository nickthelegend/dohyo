/// <reference types="vite/client" />
declare var Buffer: typeof import("buffer").Buffer;
interface ImportMetaEnv {
  readonly VITE_AGON_SERVER?: string;
}
