const TAG = /<(\/?)([A-Za-z]+)[^<>]*?(\/?)>([^<]*)/g;

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body) => {
    if (body[0] !== "#") return NAMED_ENTITIES[body] ?? entity;
    const code =
      body[1] === "x" || body[1] === "X"
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

function scalar(type, text) {
  switch (type) {
    case "string":
    case "date":
    case "data":
      return decodeEntities(text);
    case "integer":
    case "real":
      return Number(text);
    case "true":
      return true;
    case "false":
      return false;
    default:
      throw new Error(`Invalid plist: unknown element <${type}>`);
  }
}

/**
 * Parses an XML property list into plain objects, arrays and scalars.
 */
export function parsePlist(xml) {
  const stack = [];
  let root;
  let open = null;

  const add = (value) => {
    const parent = stack.at(-1);
    if (!parent) root = value;
    else if (Array.isArray(parent.value)) parent.value.push(value);
    else parent.value[parent.key] = value;
  };

  for (const [, closing, name, selfClosing, text] of xml.matchAll(TAG)) {
    if (name === "plist") continue;

    if (name === "dict" || name === "array") {
      if (closing) {
        if (!stack.pop()) throw new Error("Invalid plist: unbalanced elements");
        continue;
      }
      const value = name === "dict" ? {} : [];
      add(value);
      if (!selfClosing) stack.push({ value });
      continue;
    }

    if (closing) {
      if (!open) continue;
      if (name === "key") stack.at(-1).key = decodeEntities(open.text);
      else add(scalar(name, open.text));
      open = null;
    } else if (selfClosing) {
      add(scalar(name, ""));
    } else {
      open = { text };
    }
  }

  if (root === undefined || stack.length > 0) {
    throw new Error("Invalid plist: missing or unterminated content");
  }
  return root;
}
