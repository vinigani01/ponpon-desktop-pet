/// <reference types="vite/client" />

declare module '*.glsl?raw' {
  const shaderSource: string;
  export default shaderSource;
}

export {};
