use std::sync::MutexGuard;

impl super::Shared {
    pub(super) fn ordered(&self) -> MutexGuard<'_, ()> {
        self.order.lock().unwrap_or_else(|p| p.into_inner())
    }
}
