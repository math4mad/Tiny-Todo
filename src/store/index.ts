import { configureStore } from '@reduxjs/toolkit'
import { libraryReducer } from './librarySlice'
import { syncReducer } from './syncSlice'
import { uiReducer } from './uiSlice'

export const store = configureStore({
  reducer: {
    library: libraryReducer,
    ui: uiReducer,
    sync: syncReducer,
  },
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch
