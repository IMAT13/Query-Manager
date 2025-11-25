import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/query-core";

class TanStackStateManager {
  constructor(reactivity) {
    this.reactivity = reactivity;
    this.queries = {};
    this.mutations = {};
    this.queryClient = null;
    this.mutationClients = {};
    this.queryStates = {};
    this.latestCaches = {};
    this.mutationStates = {};
    this.globalSubscribers = {};
  }

  defineQuery({ queryKey: key, queryFn, options = {} }) {
    this.#validateKey(key);
    const normalizedKey = this.#normalizeQueryKey(key);
    const [name] = normalizedKey;
    const existingQuery = this.queries[normalizedKey];

    if (existingQuery) {
      this.#updateState({
        context: this.queryStates,
        name,
        state: existingQuery.observer.getCurrentQuery().state,
        observer: existingQuery.observer,
      });
      return existingQuery;
    }

    const client = this.#getQueryClient(name, options);
    const observer = new QueryObserver(client, {
      queryKey: normalizedKey,
      queryFn: queryFn,
      retry: 0,
      ...options,
    });

    this.#initQueryState(name, observer);
    this.#createQuerySubscription(name, observer);

    return this.#createQueryInterface(normalizedKey, name, observer);
  }

  defineMutation({ mutationKey: key, mutationFn, options = {} }) {
    this.#validateKey(key);
    const normalizedKey = this.#normalizeQueryKey(key);
    const existingMutation = this.mutations[normalizedKey];
    if (existingMutation) return existingMutation;

    const [name] = normalizedKey;
    const client = this.#getMutationClient(normalizedKey);
    const observer = new MutationObserver(client, {
      mutationKey: normalizedKey,
      mutationFn,
      ...options,
    });

    this.#initMutationState(name, observer);
    this.#createMutationSubscription(name, observer);

    return this.#createMutationInterface(normalizedKey, name, observer);
  }

  #normalizeQueryKey(key) {
    return key.map((item) => this.#normalizeItem(item)).filter((item) => !!item);
  }

  #normalizeItem(item) {
    if (Array.isArray(item)) {
      return this.#normalizeArray(item);
    }
    if (item && typeof item === "object") {
      return this.#normalizeObject(item);
    }
    return item;
  }

  #normalizeObject(object) {
    return Object.entries(object)
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, value]) => `${key}:${this.#normalizeItem(value)}`)
      .join("|");
  }

  #normalizeArray(arr) {
    return arr
      .map((item) => this.#normalizeItem(item))
      .sort()
      .join(",");
  }

  #validateKey(key) {
    if (!key || !Array.isArray(key)) {
      throw new Error("A valid array key is required");
    }
  }

  #getQueryClient(options) {
    const { enabled = false, staleTime = 0 } = options;
    if (!this.queryClient)
      this.queryClient = new QueryClient({
        defaultOptions: {
          queries: {
            enabled: enabled,
            staleTime: staleTime,
          },
        },
      });
    return this.queryClient;
  }

  #getMutationClient(key) {
    return (this.mutationClients[key] = new QueryClient());
  }

  #initQueryState(name, observer) {
    if (!this.queryStates[name]) {
      this.queryStates[name] = this.reactivity.create(observer.getCurrentResult());
    }
  }

  #initMutationState(name, observer) {
    if (!this.mutationStates[name]) {
      this.mutationStates[name] = this.reactivity.create(observer.getCurrentResult());
    }
  }

  #resetQueryOnRefetchError(state, observer) {
    if (state.isError && state.data !== undefined)
      this.queryClient.resetQueries({ queryKey: observer.options.queryKey });
  }

  #getStateUpdate(name, state, observer) {
    const { data, isPlaceholderData, dataUpdatedAt, ...rest } = state;

    const { queryHash, queryKey } = observer.options;
    const latestQueryHash = this.queryStates[name]?.queryHash;
    const latestQueryUpdatedAt = this.latestCaches[queryHash] ?? 0;

    // Scenario 1: Initial query load (no data)
    const isInitialQueryLoad = !dataUpdatedAt && !data;
    if (isInitialQueryLoad) {
      return {
        stateUpdate: {
          ...rest,
          isLoading: true,
          queryHash,
          queryKey,
        },
        queryHash,
      };
    }

    // Scenario 2: Initial cache read (cached data exists)
    const isInitialQueryCacheRead =
      !!data && dataUpdatedAt === latestQueryUpdatedAt && latestQueryHash !== queryHash;
    if (isInitialQueryCacheRead) {
      return {
        stateUpdate: {
          ...rest,
          data: data,
          isLoading: false,
          queryHash,
          queryKey,
        },
        queryHash,
      };
    }

    // Scenario 3: Refetch update (valid data for current query)
    const isRefetchQueryUpdate =
      !isPlaceholderData && !isInitialQueryCacheRead && latestQueryHash === queryHash;
    if (isRefetchQueryUpdate) {
      this.#resetQueryOnRefetchError(state, observer);
      return {
        stateUpdate: {
          ...rest,
          data: data,
          isLoading: false,
        },
        queryHash,
      };
    }

    // Scenario 4: No state update needed (cache timestamp update only)
    return { stateUpdate: null, queryHash: queryHash };
  }

  #updateState({ context, name, state, observer }) {
    const { stateUpdate, queryHash } = this.#getStateUpdate(name, state, observer);
    if (stateUpdate) this.reactivity.set(context[name], stateUpdate);
    if (!stateUpdate || stateUpdate.isLoading !== true) this.latestCaches[queryHash] = state.dataUpdatedAt;
  }

  registerGlobalSubscriber(name, subscriber) {
    if (!this.globalSubscribers[name]) this.globalSubscribers[name] = new Set();
    this.globalSubscribers[name].add(subscriber);
  }

  #createQuerySubscription(name, observer) {
    observer.subscribe((state) => {
      this.#updateState({ context: this.queryStates, name, state, observer });
      this.globalSubscribers[name]?.forEach((subscriber) => subscriber(state));
    });
  }

  #createMutationSubscription(name, observer) {
    observer.subscribe((state) => {
      this.#updateState({ context: this.mutationStates, name, state, observer });
      this.globalSubscribers[name]?.forEach((subscriber) => subscriber(state));
    });
  }

  #createQueryInterface(key, name, observer) {
    this.queries[key] = {
      state: this.reactivity.get(this.queryStates[name]),
      fetch: () => observer.refetch(),
      subscribe: (fn) => observer.subscribe((state) => fn(state)),
      observer,
      hash: observer.options.queryKey,
    };
    return this.queries[key];
  }

  #createMutationInterface(key, name, observer) {
    this.mutations[key] = {
      state: this.reactivity.get(this.mutationStates[name]),
      mutate: (variables) => observer.mutate(variables).catch((error) => error),
      subscribe: (fn) => observer.subscribe((state) => fn(state)),
      hash: observer.options.mutationKey,
    };
    return this.mutations[key];
  }
}

export default TanStackStateManager;
