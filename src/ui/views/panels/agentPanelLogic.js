import { ref } from 'vue';

// Two levels, one console. Level 1 is the owner's platform census; level 2 is
// the signed-in account's micro workspace. The server decides which level the
// caller can see, and every micro call is scoped by account server-side.
//
// This module holds the panel's state and its calls. The component keeps the
// markup and the classes, so a React component can render the same screen from
// the same logic.

export function createAgentPanel() {
  const consoleData = ref(null);
  const sectors = ref([]);
  const error = ref(null);
  const busy = ref(false);
  const form = ref({
    name: '',
    sector: '',
    country: 'NO',
    city: '',
    query: '',
    minEmployees: '',
    requireContact: true,
    requireWebsite: false,
    intervalMinutes: 60,
    limit: 25,
  });

  async function call(path, options = {}) {
    busy.value = true;
    error.value = null;
    try {
      const response = await fetch(path, {
        cache: 'no-store',
        ...options,
        headers: options.body
          ? { 'Content-Type': 'application/json' }
          : undefined,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      return payload;
    } catch (failure) {
      error.value = failure.message;
      return null;
    } finally {
      busy.value = false;
    }
  }

  async function load() {
    const payload = await call('/api/businesses/agents');
    if (payload) consoleData.value = payload;
    const registry = await fetch('/api/businesses/registries', {
      cache: 'no-store',
    });
    if (registry.ok) {
      const data = await registry.json();
      sectors.value = data.legend || [];
    }
  }

  async function createAgent() {
    const brief = {
      sector: form.value.sector || null,
      country: form.value.country || null,
      city: form.value.city || null,
      query: form.value.query || null,
      minEmployees:
        form.value.minEmployees === '' ? null : Number(form.value.minEmployees),
      requireContact: form.value.requireContact,
      requireWebsite: form.value.requireWebsite,
      limit: Number(form.value.limit) || 25,
    };
    const payload = await call('/api/businesses/agents', {
      method: 'POST',
      body: JSON.stringify({
        name: form.value.name,
        brief,
        intervalMinutes: Number(form.value.intervalMinutes) || 60,
      }),
    });
    if (payload) {
      consoleData.value = payload;
      form.value = {
        ...form.value,
        name: '',
        city: '',
        query: '',
      };
    }
  }

  async function runAgent(id) {
    const payload = await call(`/api/businesses/agents/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    });
    if (payload) consoleData.value = payload;
  }

  async function toggleAgent(agent) {
    const action = agent.status === 'paused' ? 'resume' : 'pause';
    const payload = await call(
      `/api/businesses/agents/${encodeURIComponent(agent.id)}/${action}`,
      { method: 'POST' },
    );
    if (payload) consoleData.value = payload;
  }

  async function removeAgent(id) {
    const payload = await call(`/api/businesses/agents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (payload) consoleData.value = payload;
  }

  async function setFindingStatus(finding, status) {
    const payload = await call(`/api/businesses/agents/findings/${finding.id}`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    if (payload) consoleData.value = payload;
  }

  async function armyAction(action) {
    const payload = await call('/api/businesses/army', {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    if (payload?.army) {
      consoleData.value = {
        ...consoleData.value,
        platform: { ...consoleData.value.platform, army: payload.army },
      };
    }
  }

  async function platformAction(action) {
    const payload = await call('/api/businesses/platform', {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    if (payload?.platform) {
      consoleData.value = { ...consoleData.value, platform: payload.platform };
    }
  }

  async function visualAction() {
    const payload = await call('/api/businesses/sources/visual/run', {
      method: 'POST',
      body: JSON.stringify({ limit: 3 }),
    });
    if (payload?.visual) {
      consoleData.value = {
        ...consoleData.value,
        platform: { ...consoleData.value.platform, visual: payload.visual },
      };
    }
  }

  const statuses = ['new', 'contacted', 'qualified', 'won', 'dismissed'];

  return {
    consoleData,
    sectors,
    error,
    busy,
    form,
    statuses,
    call,
    load,
    createAgent,
    runAgent,
    toggleAgent,
    removeAgent,
    setFindingStatus,
    armyAction,
    platformAction,
    visualAction,
  };
}
