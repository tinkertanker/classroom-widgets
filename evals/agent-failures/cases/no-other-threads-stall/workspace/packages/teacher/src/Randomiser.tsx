export function onCancel(state) { return { ...state, editing: false, draft: state.saved }; }
