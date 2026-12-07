import { useNavigate } from 'react-router-dom';
import { useStore } from '../../../state';
import type { ContactAddress } from '../../../state/contacts';
import { selectEffectiveKeyInfo } from '../../../state/keyring';
import { keyInfoSupportsNetwork } from '../../../state/keyring/vault-ops';
import { effectiveNetwork, isPayable } from '../../../addresses/kind';
import { PopupPath } from '../paths';

/** send to one of a contact's addresses, on that address's network - when this wallet can */
export const useSendTo = () => {
  const navigate = useNavigate();
  const keyInfo = useStore(selectEffectiveKeyInfo);
  return (addr: ContactAddress | undefined): (() => void) | undefined => {
    // the chain the address is really on, never only the stored network: an
    // older zafu filed other chains' addresses under zcash
    const network = addr && effectiveNetwork(addr);
    if (!addr || !isPayable(network)) {
      return undefined;
    }
    if (!keyInfo || !keyInfoSupportsNetwork(keyInfo, network)) {
      return undefined;
    }
    return () => navigate(PopupPath.SEND, { state: { prefillRecipient: addr.address, network } });
  };
};
