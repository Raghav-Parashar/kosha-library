import type { ComponentPropsWithoutRef, ElementType } from "react";
import { phoneRoomStyle, type RoomId, roomStyle } from "@/design/rooms";

type RoomProps<T extends ElementType> = {
  id: RoomId;
  /** The room this one becomes at phone width, when the spec gives it another. */
  phone?: RoomId;
  as?: T;
} & Omit<ComponentPropsWithoutRef<T>, "id">;

/** Puts a subtree into a room: sets the room's surface, paper, ink and accent. */
export function Room<T extends ElementType = "div">({
  id,
  phone,
  as,
  style,
  ...rest
}: RoomProps<T>) {
  const Tag = (as ?? "div") as ElementType;
  return (
    <Tag
      data-room={id}
      data-phone-room={phone}
      style={{
        ...roomStyle(id),
        ...(phone ? phoneRoomStyle(phone) : {}),
        ...style,
      }}
      {...rest}
    />
  );
}
