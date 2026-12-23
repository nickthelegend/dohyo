/// <reference types="vite/client" />
declare var Buffer: typeof import("buffer").Buffer;
interface ImportMetaEnv {
  readonly VITE_DOHYO_SERVER?: string;
}
