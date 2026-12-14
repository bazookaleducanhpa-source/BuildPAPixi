// The build plugin reads these declarations. The game receives the selected value.
export function playgroundField(key, defaultValue, options = {}) {
    return Object.prototype.hasOwnProperty.call(window.playgroundValues ?? {}, key)
        ? window.playgroundValues[key] : defaultValue;
}
