import { createStore, createTypedHooks } from 'easy-peasy'
import profileModel, { type ProfileModel } from './models/profile'

export interface StoreModel {
  profile: ProfileModel
}

// Vite replaces this at build time: true for `vite` / local, false for `vite build` deploys.
const enableReduxDevTools = import.meta.env.DEV === true

const store = createStore<StoreModel>(
  {
    profile: profileModel,
  },
  {
    name: 'Receiptly',
    // Local only — never connect Redux DevTools on deployed production builds.
    devTools: enableReduxDevTools,
  },
)

const typedHooks = createTypedHooks<StoreModel>()

export const useStoreActions = typedHooks.useStoreActions
export const useStoreDispatch = typedHooks.useStoreDispatch
export const useStoreState = typedHooks.useStoreState

export type {
  UserProfile,
  EmailAlias,
  PhoneAlias,
  InboundEmailConfig,
} from './models/profile'
export default store
