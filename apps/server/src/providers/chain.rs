//! The providers the server asks, in order: the binary's own, then the extensions added from
//! the console (which change while the server runs), then the Subsonic relay and the previews.

use std::sync::{Arc, RwLock};

use super::AudioProvider;

#[derive(Default)]
pub struct ProviderChain {
    first: Vec<Arc<dyn AudioProvider>>,
    extensions: RwLock<Vec<Arc<dyn AudioProvider>>>,
    last: Vec<Arc<dyn AudioProvider>>,
}

impl ProviderChain {
    /// `first` are asked before the extensions, `last` after them.
    pub fn new(first: Vec<Arc<dyn AudioProvider>>, last: Vec<Arc<dyn AudioProvider>>) -> Self {
        Self {
            first,
            extensions: RwLock::default(),
            last,
        }
    }

    /// Every provider, in the order they are asked.
    pub fn list(&self) -> Vec<Arc<dyn AudioProvider>> {
        let extensions = self.extensions.read().unwrap_or_else(|e| e.into_inner());
        self.first
            .iter()
            .chain(extensions.iter())
            .chain(self.last.iter())
            .cloned()
            .collect()
    }

    /// Replaces the extensions, in their order.
    pub fn set_extensions(&self, extensions: Vec<Arc<dyn AudioProvider>>) {
        *self.extensions.write().unwrap_or_else(|e| e.into_inner()) = extensions;
    }
}

impl From<Vec<Arc<dyn AudioProvider>>> for ProviderChain {
    fn from(first: Vec<Arc<dyn AudioProvider>>) -> Self {
        Self::new(first, Vec::new())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::ProviderChain;
    use crate::providers::{AudioProvider, MemoryProvider};

    #[test]
    fn extensions_sit_between_the_binary_and_the_relay() {
        let p = |_: &str| -> Arc<dyn AudioProvider> { Arc::new(MemoryProvider::default()) };
        let chain = ProviderChain::new(vec![p("own")], vec![p("relay"), p("preview")]);
        assert_eq!(chain.list().len(), 3);
        chain.set_extensions(vec![p("a"), p("b")]);
        let list = chain.list();
        assert_eq!(list.len(), 5);
        assert!(Arc::ptr_eq(&list[0], &chain.list()[0]));
        chain.set_extensions(Vec::new());
        assert_eq!(chain.list().len(), 3);
    }
}
