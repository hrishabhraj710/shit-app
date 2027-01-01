// Provider tests install explicit fetch doubles. An unmocked unit test cannot call the network.
globalThis.fetch = async () => {
  throw new Error('Outbound fetch disabled in Vitest');
};
