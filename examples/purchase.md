---
type: Ontology
title: "Purchase approval"
---

Simplified approval requires an amount below 30,000 and confirmation that the purchase is within budget. This is a fictional policy.

```jsonld
{
  "@context": {
    "owl": "http://www.w3.org/2002/07/owl#",
    "rdfs": "http://www.w3.org/2000/01/rdf-schema#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "dct": "http://purl.org/dc/terms/",
    "onto": "https://github.com/takeshy/onto-ts#",
    "ex": {
      "@id": "https://example.org/purchasing#",
      "@prefix": true
    }
  },
  "@graph": [
    {
      "@id": "https://example.org/purchasing#",
      "@type": "owl:Ontology",
      "dct:title": "Purchase approval",
      "owl:versionInfo": "1"
    },
    {
      "@id": "ex:source/policy",
      "@type": "dct:BibliographicResource",
      "dct:identifier": "policy",
      "dct:title": "Example purchase policy, section 1",
      "dct:references": "purchase.md"
    },
    {
      "@id": "ex:amount",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "Amount",
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:within_budget",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "Within budget",
      "rdfs:range": {
        "@id": "xsd:boolean"
      }
    },
    {
      "@id": "ex:PurchaseRequest",
      "@type": "owl:Class",
      "skos:prefLabel": "Purchase request",
      "onto:property": [
        {
          "@id": "ex:amount"
        },
        {
          "@id": "ex:within_budget"
        }
      ]
    },
    {
      "@id": "ex:FastTrack",
      "@type": "owl:Class",
      "dct:source": [
        {
          "@id": "ex:source/policy"
        }
      ],
      "skos:prefLabel": "Simplified approval",
      "rdfs:subClassOf": [
        {
          "@id": "ex:PurchaseRequest"
        }
      ],
      "owl:equivalentClass": {
        "@type": "owl:Class",
        "owl:intersectionOf": {
          "@list": [
            {
              "@id": "ex:PurchaseRequest"
            },
            {
              "@type": "owl:Restriction",
              "owl:onProperty": {
                "@id": "ex:amount"
              },
              "owl:someValuesFrom": {
                "@type": "rdfs:Datatype",
                "owl:onDatatype": {
                  "@id": "xsd:integer"
                },
                "owl:withRestrictions": {
                  "@list": [
                    {
                      "xsd:maxExclusive": 30000
                    }
                  ]
                }
              }
            },
            {
              "@type": "owl:Restriction",
              "owl:onProperty": {
                "@id": "ex:within_budget"
              },
              "owl:hasValue": true
            }
          ]
        }
      }
    }
  ]
}
```

```json
{
  "individuals": {
    "approved": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 29800,
        "within_budget": true
      }
    },
    "limit": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 30000,
        "within_budget": true
      }
    },
    "overBudget": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 29800,
        "within_budget": false
      }
    },
    "pending": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 29800
      }
    }
  },
  "expected": {
    "approved": {
      "FastTrack": "entailed"
    },
    "limit": {
      "FastTrack": "refuted"
    },
    "overBudget": {
      "FastTrack": "refuted"
    },
    "pending": {
      "FastTrack": "unknown"
    }
  }
}
```
