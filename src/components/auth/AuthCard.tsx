"use client";

import type { ReactNode } from "react";
import { Card, Col, Container, Row } from "react-bootstrap";
import PicklMark from "@/components/brand/PicklMark";

/**
 * The centred card the signed-out pages share — login, sign up, forgot and
 * reset password, accepting an invitation — so they read as one flow rather
 * than five designs.
 */
export default function AuthCard({
  title,
  tagline = false,
  children,
}: {
  title: string;
  /** Pickl's line under the title, on the pages a newcomer lands on. */
  tagline?: boolean;
  children: ReactNode;
}) {
  return (
    <Container as="main" className="d-flex align-items-center justify-content-center min-vh-100">
      <Row className="w-100 justify-content-center">
        <Col xs={12} sm={8} md={6} lg={4}>
          <Card className="shadow-sm">
            <Card.Body className="p-4">
              <h1
                className={`h3 text-center d-flex align-items-center justify-content-center gap-2 ${
                  tagline ? "mb-1" : "mb-3"
                }`}
              >
                <PicklMark size={26} />
                {title}
              </h1>
              {tagline && (
                <p className="text-center text-muted small mb-3">Out of the pickle, onto the plate.</p>
              )}
              {children}
            </Card.Body>
          </Card>
        </Col>
      </Row>
    </Container>
  );
}
