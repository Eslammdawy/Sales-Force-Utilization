import { createContext } from 'react';

/**
 * When true (during whole-branch PNG snapshot capture), OrgNodeCard always
 * renders in full detailed mode even if the current canvas zoom is below 0.7.
 */
export const ForceDetailedCardsContext = createContext(false);
