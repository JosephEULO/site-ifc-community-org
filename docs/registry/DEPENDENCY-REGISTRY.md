# IFC dependency registry

Specifications for the proposed registry. The JSON files are contract examples for implementation review.

| Classification | Resolution and failure behavior |
| --- | --- |
| Required | Resolve the declared capability, version and permission contract before activation. Block activation or dependent operations when unavailable. |
| Optional | Use the capability when compatible and enabled. Keep the base module functional when absent. |
| Conditional | Resolve only when the declared feature or configuration is enabled. Block that feature when its dependency cannot be satisfied. |
| External | Provided by another application or third party. Declare whether it is required, optional or conditional and document the trust boundary. |

Each consumer manifest declares a stable ID, kind, manifest version, component version, owner, supported contexts, permissions, exposed capabilities and dependency edges. An edge names a provider capability, a compatible version range and the documented public connector where applicable. Conditional edges carry a feature key. External edges also specify requiredness and fallback. A required Core dependency can be supplied by any registered Core provider that implements the contract.

The registry resolves the dependency graph before enablement, validates version and context compatibility, rejects required dependency cycles, and lists affected consumers before provider upgrades or deactivation. Apply validation to the effective platform, module and instance configuration. Failed checks preserve the last valid configuration and produce auditable reasons. Verify that optional dependencies fail gracefully, conditional dependencies become enforceable when enabled and unauthorized requests are rejected server-side.

## Worked manifests

- [Chapters](manifests/chapters.example.json) requires shared Core and frameworks, supports optional add-ons and models a feature-gated ecosystem link.
- [Location Library](manifests/location-library.example.json) illustrates a single add-on for multiple host contexts.
- [Location Library connector](manifests/location-library-connector.example.json) exposes read-only location search to Chapters. The provider also exposes save under its own management permission.
- [Spark Score connector](manifests/spark-score-connector.example.json) documents the shared scoring interface.

Identifiers and versions are examples to reconcile against deployed providers during Phase 00.
