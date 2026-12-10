import { useSyncExternalStore } from 'react'
import { getRoomList } from '../app/roomList'
import type { RoomSummary } from '../types/game'

/** Live list of joinable rooms. `loaded` is false until the first list has arrived. */
export function useRoomList(): { rooms: RoomSummary[]; loaded: boolean; refresh: () => void } {
  const list = getRoomList()
  const rooms = useSyncExternalStore(list.subscribe, list.getRooms)
  const loaded = useSyncExternalStore(list.subscribe, list.isLoaded)
  return { rooms, loaded, refresh: () => list.refresh() }
}
