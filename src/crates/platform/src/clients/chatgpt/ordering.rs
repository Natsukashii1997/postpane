use std::sync::MutexGuard;

impl super::Shared {
    pub(super) fn ordered(&self) -> MutexGuard<'_, ()> {
        self.order.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub(super) fn settle(&self) {
        drop(self.ordered());
    }
}

impl super::Channel {
    /// Waits for any inbound message already holding the ordering lock, then
    /// releases it before the caller sends or waits for a receipt.
    pub fn settle(&self) {
        self.shared.settle();
    }
}
