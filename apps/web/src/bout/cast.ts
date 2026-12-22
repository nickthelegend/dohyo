/** Who you are in the ring when you haven't said so: the fighter of your profile, or Hana before there is one. */
import { pairOf } from "../fighters";
import { usePicture } from "../lib/names";
import { useWallet } from "../lib/wallet";

export function useMyFighter(chosen?: string): string {
  const { address } = useWallet();
  const picture = usePicture(address);
  return chosen ?? (address ? pairOf(address, null, { a: picture }).a.drawing : "hana");
}
