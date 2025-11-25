export class Reactivity {
  create(initialState) {
    throw new Error("Method 'create' must be implemented.");
  }
  set(reactiveObject, newState) {
    throw new Error("Method 'set' must be implemented.");
  }
  get(reactiveObject) {
    throw new Error("Method 'get' must be implemented.");
  }
}

export class BaseReactivity extends Reactivity {
  create(initialState) {
    return initialState;
  }
  set(reactiveObject, newState) {
    Object.assign(reactiveObject, newState);
  }
  get(reactiveObject) {
    return reactiveObject;
  }
}
