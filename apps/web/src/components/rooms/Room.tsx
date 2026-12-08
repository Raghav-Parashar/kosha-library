import type { ComponentPropsWithoutRef, ElementType } from "react";
import { type RoomId, roomStyle } from "@/design/rooms";

type RoomProps<T extends ElementType> = {
  id: RoomId;
  as?: T;
} & Omit<ComponentPropsWithoutRef<T>, "id">;

/** Puts a subtree into a room: sets the room's surface, paper, ink and accent. */
export function Room<T extends ElementType = "div">({
  id,
  as,
  style,
  ...rest
}: RoomProps<T>) {
  const Tag = (as ?? "div") as ElementType;
  return (
    <Tag data-room={id} style={{ ...roomStyle(id), ...style }} {...rest} />
  );
}
