---
type: Ontology
title: "Order approval by total"
---

The line amounts and the order total are calculated from the `onto:calculations` in the definition. Enter only prices, quantities and the discount.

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
      "@id": "https://example.org/order-total#",
      "@prefix": true
    }
  },
  "@graph": [
    {
      "@id": "https://example.org/order-total#",
      "@type": "owl:Ontology",
      "dct:title": "Order approval by total",
      "owl:versionInfo": "1",
      "onto:calculations": {
        "@type": "@json",
        "@value": [
          {
            "subject": "Line",
            "formulas": {
              "line_amount": {
                "op": "multiply",
                "left": {
                  "field": "price"
                },
                "right": {
                  "field": "quantity"
                }
              }
            },
            "bind": {
              "amount": "line_amount"
            },
            "sources": [
              "pricing"
            ]
          },
          {
            "subject": "Order",
            "formulas": {
              "subtotal": {
                "op": "aggregate",
                "method": "sum",
                "via": "lines",
                "property": "amount"
              },
              "order_total": {
                "op": "subtract",
                "left": {
                  "ref": "subtotal"
                },
                "right": {
                  "field": "discount"
                }
              }
            },
            "bind": {
              "total": "order_total"
            },
            "sources": [
              "pricing"
            ]
          }
        ]
      }
    },
    {
      "@id": "ex:source/policy",
      "@type": "dct:BibliographicResource",
      "dct:identifier": "policy",
      "dct:title": "Purchasing policy 3.1",
      "rdfs:comment": "Orders of 100,000 or more need approval."
    },
    {
      "@id": "ex:source/pricing",
      "@type": "dct:BibliographicResource",
      "dct:identifier": "pricing",
      "dct:title": "Purchasing policy 2.4",
      "rdfs:comment": "The total is the sum of the lines minus the discount."
    },
    {
      "@id": "ex:lines",
      "@type": "owl:ObjectProperty",
      "rdfs:label": "Order lines",
      "rdfs:range": {
        "@id": "ex:Line"
      },
      "onto:multiple": true
    },
    {
      "@id": "ex:discount",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "Discount",
      "rdfs:range": {
        "@id": "xsd:integer"
      }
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
      "@id": "ex:price",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "Unit price",
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:quantity",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "Quantity",
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:amount",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "Line amount",
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:Order",
      "@type": "owl:Class",
      "skos:prefLabel": "Order",
      "onto:property": [
        {
          "@id": "ex:lines"
        },
        {
          "@id": "ex:discount"
        },
        {
          "@id": "ex:total"
        }
      ]
    },
    {
      "@id": "ex:Line",
      "@type": "owl:Class",
      "skos:prefLabel": "Order line",
      "onto:property": [
        {
          "@id": "ex:price"
        },
        {
          "@id": "ex:quantity"
        },
        {
          "@id": "ex:amount"
        }
      ]
    },
    {
      "@id": "ex:ApprovalRequired",
      "@type": "owl:Class",
      "dct:source": [
        {
          "@id": "ex:source/policy"
        }
      ],
      "skos:prefLabel": "Approval required",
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
                      "xsd:minInclusive": 100000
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
        "lines": [
          "first",
          "second"
        ],
        "discount": 0
      },
      "closed": [
        "lines"
      ]
    },
    "first": {
      "values": {
        "price": 40000,
        "quantity": 2
      }
    },
    "second": {
      "values": {
        "price": 20000,
        "quantity": 1
      }
    }
  },
  "expected": {
    "order": {
      "ApprovalRequired": "entailed"
    }
  }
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
        "lines": [
          "first",
          "second"
        ],
        "discount": 1
      },
      "closed": [
        "lines"
      ]
    },
    "first": {
      "values": {
        "price": 40000,
        "quantity": 2
      }
    },
    "second": {
      "values": {
        "price": 20000,
        "quantity": 1
      }
    }
  },
  "expected": {
    "order": {
      "ApprovalRequired": "refuted"
    }
  }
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
        "lines": [
          "first",
          "second"
        ]
      },
      "closed": [
        "lines"
      ]
    },
    "first": {
      "values": {
        "price": 40000,
        "quantity": 2
      }
    },
    "second": {
      "values": {
        "price": 20000,
        "quantity": 1
      }
    }
  },
  "expected": {
    "order": {
      "ApprovalRequired": "unknown"
    }
  }
}
```
