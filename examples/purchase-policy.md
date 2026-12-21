---
type: Ontology
title: "Purchase approval with exceptions"
---

A fictional approval policy. Use purchase-table.json to apply exclusions and priority after classification.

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
      "dct:title": "Purchase approval with exceptions",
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
      "@id": "ex:personal",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:range": {
        "@id": "xsd:boolean"
      }
    },
    {
      "@id": "ex:special",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:range": {
        "@id": "xsd:boolean"
      }
    },
    {
      "@id": "ex:new_vendor",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:range": {
        "@id": "xsd:boolean"
      }
    },
    {
      "@id": "ex:net",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:range": {
        "@id": "xsd:integer"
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
        },
        {
          "@id": "ex:personal"
        },
        {
          "@id": "ex:special"
        },
        {
          "@id": "ex:new_vendor"
        },
        {
          "@id": "ex:net"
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
    },
    {
      "@id": "ex:LowNet",
      "@type": "owl:Class",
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
                "@id": "ex:net"
              },
              "owl:someValuesFrom": {
                "@type": "rdfs:Datatype",
                "owl:onDatatype": {
                  "@id": "xsd:integer"
                },
                "owl:withRestrictions": {
                  "@list": [
                    {
                      "xsd:maxExclusive": 20000
                    }
                  ]
                }
              }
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
        "within_budget": true,
        "personal": false,
        "special": false,
        "new_vendor": false
      }
    },
    "specialItem": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 29800,
        "within_budget": true,
        "personal": false,
        "special": true,
        "new_vendor": true
      }
    },
    "newVendor": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 29800,
        "within_budget": true,
        "personal": false,
        "special": false,
        "new_vendor": true
      }
    },
    "excluded": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 29800,
        "within_budget": true,
        "personal": true,
        "special": false,
        "new_vendor": false
      }
    },
    "pending": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 29800,
        "within_budget": true,
        "personal": false,
        "new_vendor": false
      }
    },
    "limit": {
      "types": [
        "PurchaseRequest"
      ],
      "values": {
        "amount": 30000,
        "within_budget": true,
        "personal": false,
        "special": false,
        "new_vendor": false
      }
    }
  },
  "expected": {
    "approved": {
      "FastTrack": "entailed",
      "LowNet": "unknown"
    },
    "specialItem": {
      "FastTrack": "entailed",
      "LowNet": "unknown"
    },
    "newVendor": {
      "FastTrack": "entailed",
      "LowNet": "unknown"
    },
    "excluded": {
      "FastTrack": "entailed",
      "LowNet": "unknown"
    },
    "pending": {
      "FastTrack": "entailed",
      "LowNet": "unknown"
    },
    "limit": {
      "FastTrack": "refuted",
      "LowNet": "unknown"
    }
  }
}
```
