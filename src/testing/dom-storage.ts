// Node 25 exposes a storage placeholder without a backing file. Use the DOM fixture’s isolated web storage.
if (typeof window !== "undefined" && "happyDOM" in window) {
  const { Storage } = await import("happy-dom");
  Object.defineProperties(globalThis, {
    Storage: { value: Storage, configurable: true, writable: true },
    localStorage: { value: new Storage(), configurable: true, writable: true },
    sessionStorage: { value: new Storage(), configurable: true, writable: true },
  });
}

export {};
