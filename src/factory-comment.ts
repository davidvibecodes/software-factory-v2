// Every factory comment starts with a visible line naming the factory and carries a hidden marker.

export const FACTORY_LINE = "**Software factory**";
export const FACTORY_MARKER = "<!-- software-factory -->";

export function factoryComment(text: string): string {
  return `${FACTORY_LINE}\n\n${text}\n\n${FACTORY_MARKER}`;
}
