---
type: Ontology
title: "Free shipping"
---

# Free shipping

Orders qualify for free shipping at a total of 5,000 or more. An order with no recorded total stays undecided.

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
      "@id": "https://example.org/shop#",
      "@prefix": true
    }
  },
  "@graph": [
    {
      "@id": "https://example.org/shop#",
      "@type": "owl:Ontology",
      "dct:title": "Free shipping"
    },
    {
      "@id": "ex:total",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "Order total",
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:Order",
      "@type": "owl:Class",
      "onto:property": [
        {
          "@id": "ex:total"
        }
      ]
    },
    {
      "@id": "ex:FreeShipping",
      "@type": "owl:Class",
      "rdfs:subClassOf": [
        {
          "@id": "ex:Order"
        }
      ],
      "owl:equivalentClass": {
        "@type": "owl:Class",
        "owl:intersectionOf": {
          "@list": [
            {
              "@id": "ex:Order"
            },
            {
              "@type": "owl:Restriction",
              "owl:onProperty": {
                "@id": "ex:total"
              },
              "owl:someValuesFrom": {
                "@type": "rdfs:Datatype",
                "owl:onDatatype": {
                  "@id": "xsd:integer"
                },
                "owl:withRestrictions": {
                  "@list": [
                    {
                      "xsd:minInclusive": 5000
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
    "order": {
      "types": [
        "Order"
      ],
      "values": {
        "total": 4200
      }
    },
    "exact": {
      "types": [
        "Order"
      ],
      "values": {
        "total": 5000
      }
    },
    "pending": {
      "types": [
        "Order"
      ]
    }
  },
  "expected": {
    "order": {
      "FreeShipping": "refuted"
    },
    "exact": {
      "FreeShipping": "entailed"
    },
    "pending": {
      "FreeShipping": "unknown"
    }
  }
}
```
